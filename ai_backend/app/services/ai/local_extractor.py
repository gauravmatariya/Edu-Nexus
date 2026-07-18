import re
import uuid
from typing import Dict, Any, List

class LocalExtractor:
    """
    A robust, local Python-based ML/NLP extractor for academic documents.
    This runs completely locally without requiring external APIs (like OpenRouter).
    It uses regex and heuristics to identify modules and fields.
    """
    
    def __init__(self):
        # Common module headings in academic/faculty forms
        self.module_patterns = {
            "Personal Details": [r"(?i)personal\s+details", r"(?i)basic\s+information", r"(?i)profile"],
            "Education": [r"(?i)education", r"(?i)academic\s+qualifications", r"(?i)degrees"],
            "Experience": [r"(?i)experience", r"(?i)employment\s+history", r"(?i)work\s+experience"],
            "Publications": [r"(?i)publications", r"(?i)research\s+papers", r"(?i)books\s+published"],
            "Projects": [r"(?i)projects", r"(?i)research\s+projects", r"(?i)grants"],
            "Awards": [r"(?i)awards", r"(?i)honors", r"(?i)achievements"],
            "Certifications": [r"(?i)certifications", r"(?i)courses"],
            "Seminars": [r"(?i)seminars", r"(?i)workshops", r"(?i)conferences"]
        }
        
        # Common fields to extract if found
        self.common_fields = {
            "Name": r"(?i)(?:name|full\s+name)[\s\:\-]+([a-z\s]+)",
            "Email": r"([a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+)",
            "Phone": r"(?i)(?:phone|mobile|contact)[\s\:\-]+([\d\+\-\(\)\s]{8,15})",
            "Department": r"(?i)(?:department|dept)[\s\:\-]+([a-z\s]+)",
            "Designation": r"(?i)(?:designation|title|position)[\s\:\-]+([a-z\s]+)",
            "Date": r"(?i)(?:date)[\s\:\-]+([\d]{1,2}[\/\-][\d]{1,2}[\/\-][\d]{2,4})",
        }

    def extract(self, text: str) -> Dict[str, Any]:
        """
        Parses text and extracts structure locally.
        Returns a dictionary compatible with the frontend expectations.
        """
        modules = []
        metadata = {"processedBy": "LocalEngine", "confidence": "high"}
        
        # Split text into potential sections by looking for double newlines or common headings
        lines = text.split('\n')
        
        current_module_name = "General Information"
        current_fields = []
        
        # Attempt to find global fields first
        global_fields = self._extract_common_fields(text)
        if global_fields:
            for k, v in global_fields.items():
                current_fields.append({
                    "id": str(uuid.uuid4()),
                    "name": k,
                    "label": k,
                    "type": self._infer_type(k),
                    "required": True,
                    "value": v
                })
        
        for line in lines:
            line = line.strip()
            if not line:
                continue
            
            # Check if line is a module heading
            matched_module = self._detect_module_heading(line)
            if matched_module:
                # Save previous module if it has fields
                if current_fields:
                    modules.append({
                        "id": str(uuid.uuid4()),
                        "name": current_module_name,
                        "description": f"Extracted {current_module_name} section",
                        "fields": current_fields
                    })
                current_module_name = matched_module
                current_fields = []
                continue
                
            # Otherwise, check if it's a field-value pair
            field = self._extract_field_from_line(line)
            if field:
                # Avoid duplicates
                if not any(f['name'] == field['name'] for f in current_fields):
                    current_fields.append(field)
        
        # Add the last module
        if current_fields or current_module_name != "General Information":
            modules.append({
                "id": str(uuid.uuid4()),
                "name": current_module_name,
                "description": f"Extracted {current_module_name} section",
                "fields": current_fields
            })
            
        # If absolutely no modules were found, create a generic one from the whole text
        if not modules:
            modules = self._create_generic_module(text)
            
        return {
            "bundleName": "Auto-Extracted Document",
            "modules": modules,
            "metadata": metadata,
            "extractedStructure": text[:1000] # Preview
        }

    def _detect_module_heading(self, line: str) -> str:
        """Checks if a short line looks like a major heading."""
        if len(line) > 50:
            return None
        for mod_name, patterns in self.module_patterns.items():
            for pat in patterns:
                if re.search(pat, line):
                    return mod_name
        return None

    def _extract_common_fields(self, text: str) -> Dict[str, str]:
        """Extract globally common fields using regex."""
        found = {}
        for field_name, pattern in self.common_fields.items():
            match = re.search(pattern, text)
            if match:
                val = match.group(1).strip()
                if val and len(val) > 2:
                    found[field_name] = val
        return found

    def _extract_field_from_line(self, line: str) -> Dict[str, Any]:
        """Attempts to extract a Key: Value pair from a single line."""
        # Look for "Key : Value" or "Key - Value"
        match = re.match(r"^([a-zA-Z\s\(\)]+)[\:\-]\s*(.+)$", line)
        if match:
            key = match.group(1).strip()
            val = match.group(2).strip()
            if len(key) > 2 and len(key) < 40:
                # Cleanup key for name
                name = re.sub(r'[^a-zA-Z0-9_]', '', key.replace(' ', '_').lower())
                if not name:
                    name = "field_" + str(uuid.uuid4())[:8]
                return {
                    "id": str(uuid.uuid4()),
                    "name": name,
                    "label": key,
                    "type": self._infer_type(key),
                    "required": False,
                    "value": val
                }
        return None

    def _infer_type(self, key: str) -> str:
        """Infers the field type based on the label name."""
        key = key.lower()
        if "date" in key or "year" in key:
            return "date"
        if "email" in key:
            return "email"
        if "phone" in key or "mobile" in key:
            return "tel"
        if "description" in key or "summary" in key or "details" in key:
            return "textarea"
        if "upload" in key or "file" in key or "document" in key:
            return "file"
        return "text"

    def _create_generic_module(self, text: str) -> List[Dict[str, Any]]:
        """Fallback if no structure could be found."""
        return [{
            "id": str(uuid.uuid4()),
            "name": "Document Content",
            "description": "Auto-generated generic structure",
            "fields": [
                {
                    "id": str(uuid.uuid4()),
                    "name": "content",
                    "label": "Extracted Content",
                    "type": "textarea",
                    "required": False,
                    "value": text[:500] + ("..." if len(text) > 500 else "")
                }
            ]
        }]

# Singleton instance
local_extractor = LocalExtractor()
