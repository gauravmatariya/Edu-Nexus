/**
 * tests/fixtures/documents.js — Synthetic document buffers for upload tests.
 *
 * Provides minimal valid and invalid file buffers without external file deps.
 */

// Minimal valid PDF (bare bones PDF 1.4 structure — parseable but empty)
const MINIMAL_PDF_BYTES = Buffer.from(
  "%PDF-1.4\n" +
  "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n" +
  "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n" +
  "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n" +
  "xref\n0 4\n0000000000 65535 f\n0000000009 00000 n\n" +
  "0000000058 00000 n\n0000000115 00000 n\n" +
  "trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF"
);

// Minimal valid XLSX (base64-encoded minimal Open XML package)
// This is a real empty .xlsx represented as bytes
const MINIMAL_XLSX_BASE64 =
  "UEsDBBQACAgIAAAAIQAAAAAAAAAAAAAAAAAQAAAAZG9jUHJvcHMvYXBwLnhtbAEAAAAA" +
  "UEsDBBQACAgIAAAAIQAAAAAAAAAAAAAAAAAUAAAAeGwvd29ya2Jvb2sueG1sAQAAAABQ" +
  "SwECFAAUAAgICAAAACEAAAAAAAAAAAAAAAAQAAAAZG9jUHJvcHMvYXBwLnhtbAAAAAAA" +
  "UEsBAhQAFAAICAgAAAAhAAAAAAAAAAAAAAAAFAAAAHhsL3dvcmtib29rLnhtbAAAAAAA" +
  "UEsFBgAAAAACAAIAeAAAACgAAAAA";
const MINIMAL_XLSX_BYTES = Buffer.from(MINIMAL_XLSX_BASE64, "base64");

// Malformed PDF (wrong header)
const MALFORMED_PDF_BYTES = Buffer.from("This is not a PDF file at all.");

// Oversized buffer (11 MB — exceeds 10 MB limit)
const OVERSIZED_BYTES = Buffer.alloc(11 * 1024 * 1024, "x");

// Realistic CSV with institutional data
const FACULTY_CSV_BYTES = Buffer.from(
  "Employee ID,Full Name,Department,Designation,Experience,Qualification\n" +
  "FAC001,Dr. Amit Sharma,CE,Professor,15,PhD\n" +
  "FAC002,Ms. Priya Patel,IT,Assistant Professor,5,MTech\n" +
  "FAC003,Mr. Rahul Mehta,Civil,Lecturer,3,BTech\n"
);

// NAAC-style Excel data as CSV (tab-separated)
const NAAC_TSV_BYTES = Buffer.from(
  "Criterion\tKey Indicator\tMetric\tScore\n" +
  "1\t1.1\t1.1.1\t3.5\n" +
  "1\t1.2\t1.2.1\t4.0\n" +
  "2\t2.1\t2.1.1\t3.0\n"
);

module.exports = {
  MINIMAL_PDF_BYTES,
  MINIMAL_XLSX_BYTES,
  MALFORMED_PDF_BYTES,
  OVERSIZED_BYTES,
  FACULTY_CSV_BYTES,
  NAAC_TSV_BYTES,
};
