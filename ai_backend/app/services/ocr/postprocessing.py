import re
import unicodedata

class TextPostprocessor:
    """
    Cleans and normalizes OCR extracted text.
    """
    
    @staticmethod
    def process(text: str) -> str:
        if not text:
            return ""
            
        # 1. Normalize Unicode (NFKC normalizes ligatures like ﬁ to fi)
        cleaned = unicodedata.normalize('NFKC', text)
        
        # 2. Fix broken lines (lines ending with hyphen usually continue on the next line)
        # Replaces "word-\npart" with "wordpart"
        cleaned = re.sub(r'(\w+)-\n(\w+)', r'\1\2', cleaned)
        
        # 3. Remove duplicate spaces (but preserve newlines for paragraph structure)
        # First, split by lines
        lines = cleaned.split('\n')
        processed_lines = []
        for line in lines:
            # Replace multiple spaces with a single space
            line = re.sub(r'[ \t]+', ' ', line).strip()
            processed_lines.append(line)
            
        # 4. Remove multiple empty newlines (reduce to max 2 newlines for paragraph breaks)
        cleaned = "\n".join(processed_lines)
        cleaned = re.sub(r'\n{3,}', '\n\n', cleaned)
        
        return cleaned.strip()
