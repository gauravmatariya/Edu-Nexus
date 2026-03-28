const { google } = require("googleapis");
const googleDriveService = require("./googleDrive");

class GoogleSheetsService {
    constructor() {
        this.sheets = null;
    }

    // Initialize sheets API lazily
    initSheets() {
        if (!this.sheets) {
            const auth = googleDriveService.getOAuthClient();
            if (!auth) throw new Error("Google API Client not authenticated");
            this.sheets = google.sheets({ version: "v4", auth });
        }
        return this.sheets;
    }

    /**
     * Synchronous duplicate detection checks before array inserts
     */
    async checkDuplicate(spreadsheetId, sectionName, rowData) {
        const sheets = this.initSheets();

        let checkIndices = [];
        const normalizedSection = sectionName.toLowerCase().replace(/[^a-z0-9]/g, '');

        if (normalizedSection.includes('researchpaper')) {
            checkIndices = [3, 4, 5, 10]; // Author, Article Title, Journal, Year
        } else if (normalizedSection.includes('conferenceparticipation')) {
            checkIndices = [3, 4, 5, 8]; // Author, Title, Details, Dates
        } else if (normalizedSection.includes('seedmoney')) {
            checkIndices = [1, 6]; // Project Code, Project Title
        } else if (normalizedSection.includes('patent')) {
            checkIndices = [5, 7]; // Patent Title, App Number
        } else if (normalizedSection.includes('qualifying')) {
            checkIndices = [5, 6]; // Student Name, Exam Name
        } else if (normalizedSection.includes('placement')) {
            checkIndices = [1, 5, 6]; // Faculty/Student Name, Company Name, Academic Year
        } else {
            return false; // Skip duplicate checks for unsupported form types
        }

        try {
            const meta = await sheets.spreadsheets.get({ spreadsheetId });
            const sheetName = meta.data.sheets[0].properties.title;

            const rangeToSearch = `${sheetName}!A1:Z3000`;
            const response = await sheets.spreadsheets.values.get({
                spreadsheetId,
                range: rangeToSearch,
            });

            const rows = response.data.values || [];
            let inSection = false;

            const KNOWN_SECTIONS = [
                "Research Grant", "Conference Participation by Faculty / Students", "Seed Money",
                "Research Paper / Conference Paper Publication", "Book / Book Chapters", "Consultancy",
                "Patent Details", "E Contents Developed by Faculties", "Workshops / Seminar / Symposium / FDP / STTP",
                "Fellowships", "Award / Recognitions won by Faculty / Students", "Career Counseling & Guidance",
                "Capacity & Skill Development Programs", "Sports / Events / Competitions / Cultural Programs organized by Department",
                "Professional Development / Administrative Training", "Students Qualifying Exams",
                "Students Undergoing Online Courses", "Faculty Development Program Attended by Faculty",
                "Collaboration / MoU", "PhD Award", "Placement Details"
            ].map(s => s.toLowerCase().replace(/[^a-z0-9]/g, ''));

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                if (!row || row.length === 0) continue;

                const rowString = row.join("").toLowerCase().replace(/[^a-z0-9]/g, '');

                if (!inSection && rowString.includes(normalizedSection)) {
                    inSection = true;
                    continue; // Skip the header itself
                }

                if (inSection) {
                    // Stop searching if we hit a boundary to avoid cross-contamination
                    let isNextSection = false;
                    for (const known of KNOWN_SECTIONS) {
                        if (known !== normalizedSection && rowString.includes(known) && rowString.length > 5) {
                            isNextSection = true;
                            break;
                        }
                    }

                    if (isNextSection) break;

                    const isEmpty = row.every(cell => !cell || cell.toString().trim() === "");
                    if (isEmpty) continue; // Keep scanning across empty gaps in blocks

                    let isDuplicate = true;
                    for (let idx of checkIndices) {
                        const existingVal = (row[idx] || '').toString().toLowerCase().trim();
                        const newVal = (rowData[idx] || '').toString().toLowerCase().trim();

                        if (!existingVal || existingVal !== newVal) {
                            isDuplicate = false;
                            break;
                        }
                    }

                    if (isDuplicate) return true;
                }
            }

            return false;
        } catch (error) {
            console.error("Validation sync failed:", error.message);
            throw error;
        }
    }

    /**
     * Insert data into the next empty row of a specific section
     * @param {string} spreadsheetId 
     * @param {string} sectionName e.g., "Research Grant"
     * @param {Array} rowData Array of values to insert
     */
    async insertDataInSection(spreadsheetId, sectionName, rowData) {
        const sheets = this.initSheets();

        const KNOWN_SECTIONS = [
            "Research Grant",
            "Conference Participation by Faculty / Students",
            "Seed Money",
            "Research Paper / Conference Paper Publication",
            "Book / Book Chapters",
            "Consultancy",
            "Patent Details",
            "E Contents Developed by Faculties",
            "Workshops / Seminar / Symposium / FDP / STTP",
            "Fellowships",
            "Award / Recognitions won by Faculty / Students",
            "Career Counseling & Guidance",
            "Capacity & Skill Development Programs",
            "Sports / Events / Competitions / Cultural Programs organized by Department",
            "Professional Development / Administrative Training",
            "Students Qualifying Exams",
            "Students Undergoing Online Courses",
            "Faculty Development Program Attended by Faculty",
            "Collaboration / MoU",
            "PhD Award",
            "Placement Details"
        ].map(s => s.toLowerCase().replace(/[^a-z0-9]/g, ''));

        try {
            // 1. Fetch spreadsheet metadata to get Sheet1's ID and name
            const meta = await sheets.spreadsheets.get({ spreadsheetId });
            const sheet = meta.data.sheets[0];
            const sheetName = sheet.properties.title;
            const sheetId = sheet.properties.sheetId;

            // 2. Fetch the first 3000 rows
            const rangeToSearch = `${sheetName}!A1:Z3000`;
            const response = await sheets.spreadsheets.values.get({
                spreadsheetId,
                range: rangeToSearch,
            });

            const rows = response.data.values || [];
            let sectionStartIndex = -1;
            let targetRowIndex = -1;
            let insertNewRow = false;

            // 3. Find the section header
            const normalizedSearch = sectionName.toLowerCase().replace(/[^a-z0-9]/g, '');

            for (let i = 0; i < rows.length; i++) {
                const rowString = rows[i].join("").toLowerCase().replace(/[^a-z0-9]/g, '');
                if (rowString.includes(normalizedSearch)) {
                    sectionStartIndex = i;
                    break;
                }
            }

            if (sectionStartIndex === -1) {
                throw new Error(`Section "${sectionName}" not found in sheet. Please verify exact section titles.`);
            }

            // 4. Scan downwards to find an empty row or the next section
            for (let i = sectionStartIndex + 1; i < rows.length; i++) {
                const row = rows[i];
                const rowString = row.join("").toLowerCase().replace(/[^a-z0-9]/g, '');

                // An empty row in Google Sheets API can be an empty array [] or an array of empty strings
                const isEmpty = !row || row.length === 0 || row.every(cell => !cell || cell.toString().trim() === "");

                if (isEmpty) {
                    targetRowIndex = i + 1; // +1 because Sheets are 1-indexed (A1, A2...)
                    break;
                }

                // If we hit another known section string, the current section has no empty rows left
                let hitNextSection = false;
                for (const known of KNOWN_SECTIONS) {
                    if (known !== normalizedSearch && rowString.includes(known) && rowString.length > 5) {
                        hitNextSection = true;
                        break;
                    }
                }

                if (hitNextSection) {
                    // We must physically insert a new row BEFORE this next section to make space
                    targetRowIndex = i + 1; // Position of the next section
                    insertNewRow = true;
                    break;
                }
            }

            // 5. If no empty row found before end of fetched data, we append at the very end
            if (targetRowIndex === -1) {
                targetRowIndex = rows.length + 1;
            }

            // 6. Physically insert a new row if we hit a boundary
            if (insertNewRow) {
                await sheets.spreadsheets.batchUpdate({
                    spreadsheetId,
                    requestBody: {
                        requests: [
                            {
                                insertDimension: {
                                    range: {
                                        sheetId: sheetId,
                                        dimension: "ROWS",
                                        startIndex: targetRowIndex - 1, // 0-indexed
                                        endIndex: targetRowIndex
                                    },
                                    inheritFromBefore: true
                                }
                            }
                        ]
                    }
                });
                console.log(`+ Inserted new physical row at index ${targetRowIndex} for section ${sectionName}`);
            }

            // 7. Update the empty row with new data
            const targetRange = `${sheetName}!A${targetRowIndex}`;

            await sheets.spreadsheets.values.update({
                spreadsheetId,
                range: targetRange,
                valueInputOption: "USER_ENTERED",
                requestBody: {
                    values: [rowData]
                }
            });

            console.log(`✓ Inserted data for ${sectionName} at row ${targetRowIndex}`);
            return { success: true, row: targetRowIndex };

        } catch (error) {
            console.error("Error inserting into Google Sheets:", error.message);
            throw error;
        }
    }
    /**
     * Read entire spreadsheet and parse it into sections with headers and rows
     * @param {string} spreadsheetId
     * @returns {Promise<Array<{section: string, headers: string[], rows: string[][]}>>}
     */
    async readAllSections(spreadsheetId) {
        const sheets = this.initSheets();

        const KNOWN_SECTIONS = [
            "Research Grant",
            "Conference Participation by Faculty / Students",
            "Seed Money",
            "Research Paper / Conference Paper Publication",
            "Book / Book Chapters",
            "Consultancy",
            "Patent Details",
            "E Contents Developed by Faculties",
            "Workshops / Seminar / Symposium / FDP / STTP Organized by the Institute",
            "Fellowships",
            "Award / Recognitions won by Faculty / Students",
            "Career Counseling & Guidance",
            "Capacity & Skill Development Programs for Students",
            "Sports / Events / Competitions / Cultural Programs organized by Department",
            "Professional Development / Administrative Training",
            "Students Qualifying Exams",
            "Students Undergoing Online Courses",
            "Faculty Development Program Attended by Faculty",
            "Collaboration / MoU",
            "PhD Award",
            "Placement Details"
        ];

        const normalizedSections = KNOWN_SECTIONS.map(s => s.toLowerCase().replace(/[^a-z0-9]/g, ''));

        const meta = await sheets.spreadsheets.get({ spreadsheetId });
        const sheetName = meta.data.sheets[0].properties.title;

        const response = await sheets.spreadsheets.values.get({
            spreadsheetId,
            range: `${sheetName}!A1:Z3000`,
        });

        const rows = response.data.values || [];
        const result = [];

        let currentSection = null;
        let currentHeaders = [];
        let currentRows = [];
        let expectHeaders = false;

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const rowStr = (row || []).join("").toLowerCase().replace(/[^a-z0-9]/g, '');
            const isEmpty = !row || row.length === 0 || row.every(c => !c || c.toString().trim() === '');

            // Check if this row is a known section header
            const matchedSection = KNOWN_SECTIONS.find((s, idx) => 
                rowStr.includes(normalizedSections[idx]) && rowStr.length > 3
            );

            if (matchedSection) {
                // Save the previous section if there was one
                if (currentSection) {
                    result.push({ section: currentSection, headers: currentHeaders, rows: currentRows });
                }
                currentSection = matchedSection;
                currentHeaders = [];
                currentRows = [];
                expectHeaders = true;
                continue;
            }

            if (!currentSection) continue;

            // Next non-empty row after section name is the column header row
            if (expectHeaders && !isEmpty) {
                currentHeaders = (row || []).map(c => c ? c.toString().trim() : '');
                expectHeaders = false;
                continue;
            }

            // Stop collecting rows when a new section starts (handled above), but skip pure empty rows
            if (isEmpty) continue;

            // Check if this row is actually another section we haven't matched yet 
            // (handles section names that appear mid-scan)
            currentRows.push((row || []).map(c => c ? c.toString().trim() : ''));
        }

        // Push last section
        if (currentSection) {
            result.push({ section: currentSection, headers: currentHeaders, rows: currentRows });
        }

        return result;
    }
}

module.exports = new GoogleSheetsService();
