const fs = require('fs');
const path = require('path');

function getFiles(dir, files = []) {
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      getFiles(filePath, files);
    } else if (filePath.endsWith('.js') || filePath.endsWith('.jsx')) {
      files.push(filePath);
    }
  }
  return files;
}

const srcFiles = getFiles(path.join(__dirname, 'src'));
let hasError = false;

srcFiles.forEach(file => {
  const content = fs.readFileSync(file, 'utf-8');
  const importRegex = /import\s+.*?\s+from\s+['"](.*?)['"]/g;
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    const importPath = match[1];
    if (importPath.startsWith('.')) {
      const dir = path.dirname(file);
      const resolvedPath = path.resolve(dir, importPath);
      
      const targetDir = path.dirname(resolvedPath);
      const targetBase = path.basename(resolvedPath);
      
      if (fs.existsSync(targetDir)) {
        const actualFiles = fs.readdirSync(targetDir);
        const exactMatch = actualFiles.find(f => f === targetBase || f === targetBase + '.js' || f === targetBase + '.jsx' || f === targetBase + '.css');
        const caseInsensitiveMatch = actualFiles.find(f => f.toLowerCase() === targetBase.toLowerCase() || f.toLowerCase() === targetBase.toLowerCase() + '.js' || f.toLowerCase() === targetBase.toLowerCase() + '.jsx' || f.toLowerCase() === targetBase.toLowerCase() + '.css');
        
        if (!exactMatch && caseInsensitiveMatch) {
          console.log(`Case mismatch in ${file}: imported '${importPath}' but actual file is '${caseInsensitiveMatch}'`);
          hasError = true;
        } else if (!exactMatch && !caseInsensitiveMatch) {
            const maybeDir = path.join(targetDir, targetBase);
            if (fs.existsSync(maybeDir) && fs.statSync(maybeDir).isDirectory()) {
                const dirFiles = fs.readdirSync(maybeDir);
                const indexMatch = dirFiles.find(f => f === 'index.js' || f === 'index.jsx');
                if (!indexMatch) {
                    // console.log(`Not found (dir without index): ${importPath} in ${file}`);
                }
            } else {
                console.log(`Not found: ${importPath} in ${file}`);
                hasError = true;
            }
        }
      } else {
        console.log(`Dir not found: ${targetDir} from ${file}`);
      }
    }
  }
});

if (!hasError) console.log('No case mismatches found.');
