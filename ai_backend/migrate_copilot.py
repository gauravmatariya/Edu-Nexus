import os
import re

def convert_js_to_py(js_code):
    py_code = js_code
    
    # Remove 'use strict'
    py_code = re.sub(r'"use strict";?\n', '', py_code)
    
    # Block comments to docstrings
    py_code = re.sub(r'/\*\*(.*?)\*/', lambda m: f'"""{m.group(1)}"""', py_code, flags=re.DOTALL)
    
    # Line comments
    py_code = re.sub(r'//(.*)', r'#\1', py_code)
    
    # Requires -> imports (very rough)
    # const { x } = require("...");
    py_code = re.sub(r'const\s+\{([^}]+)\}\s*=\s*require\(([^)]+)\);?', r'# import \1 from \2', py_code)
    py_code = re.sub(r'const\s+([a-zA-Z0-9_]+)\s*=\s*require\(([^)]+)\);?', r'# import \1 from \2', py_code)
    
    # Class definitions
    py_code = re.sub(r'class\s+([a-zA-Z0-9_]+)\s*(?:extends\s+([a-zA-Z0-9_]+))?\s*\{', 
                     lambda m: f'class {m.group(1)}' + (f'({m.group(2)}):' if m.group(2) else ':'), py_code)
    
    # constructor
    py_code = re.sub(r'constructor\s*\((.*?)\)\s*\{', r'def __init__(self, \1):', py_code)
    
    # Methods (async)
    py_code = re.sub(r'async\s+([a-zA-Z0-9_]+)\s*\((.*?)\)\s*\{', r'async def \1(self, \2):', py_code)
    
    # Methods (sync)
    # Need to be careful with normal functions vs method definitions
    # Usually indented by 2 or 4 spaces
    py_code = re.sub(r'^(\s+)([a-zA-Z0-9_]+)\s*\((.*?)\)\s*\{', r'\1def \2(self, \3):', py_code, flags=re.MULTILINE)
    
    # get property()
    py_code = re.sub(r'^(\s+)get\s+([a-zA-Z0-9_]+)\s*\(\)\s*\{', r'\1@property\n\1def \2(self):', py_code, flags=re.MULTILINE)
    
    # Throw error
    py_code = re.sub(r'throw\s+new\s+[a-zA-Z0-9_]+\((.*?)\);?', r'raise Exception(\1)', py_code)
    
    # module.exports
    py_code = re.sub(r'module\.exports\s*=\s*.*?;?', r'# module.exports removed', py_code, flags=re.DOTALL)
    
    # this. -> self.
    py_code = py_code.replace('this.', 'self.')
    
    # null -> None, true -> True, false -> False
    py_code = re.sub(r'\bnull\b', 'None', py_code)
    py_code = re.sub(r'\btrue\b', 'True', py_code)
    py_code = re.sub(r'\bfalse\b', 'False', py_code)
    
    # Remove closing braces that are on their own line
    py_code = re.sub(r'^\s*\}\s*;?\s*$', '', py_code, flags=re.MULTILINE)
    
    return py_code

def main():
    src_dir = r"c:\Users\PC\OneDrive\Desktop\Edunexus\backend\ai"
    dst_dir = r"c:\Users\PC\OneDrive\Desktop\Edunexus\ai_backend\copilot"
    
    if not os.path.exists(dst_dir):
        os.makedirs(dst_dir)
        
    for root, dirs, files in os.walk(src_dir):
        for file in files:
            if file.endswith('.js') or file.endswith('.md'):
                src_path = os.path.join(root, file)
                rel_path = os.path.relpath(src_path, src_dir)
                
                # change extension
                if file.endswith('.js'):
                    dst_file = rel_path[:-3] + '.py'
                else:
                    dst_file = rel_path
                    
                dst_path = os.path.join(dst_dir, dst_file)
                dst_dir_path = os.path.dirname(dst_path)
                
                if not os.path.exists(dst_dir_path):
                    os.makedirs(dst_dir_path)
                    
                with open(src_path, 'r', encoding='utf-8') as f:
                    content = f.read()
                    
                if file.endswith('.js'):
                    content = convert_js_to_py(content)
                    # Create empty __init__.py if missing
                    init_py = os.path.join(dst_dir_path, '__init__.py')
                    if not os.path.exists(init_py):
                        with open(init_py, 'w', encoding='utf-8') as f:
                            pass
                            
                with open(dst_path, 'w', encoding='utf-8') as f:
                    f.write(content)

if __name__ == "__main__":
    main()
