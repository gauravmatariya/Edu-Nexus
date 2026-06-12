const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(function(file) {
    file = path.join(dir, file);
    const stat = fs.statSync(file);
    if (stat && stat.isDirectory()) { 
      if (!file.includes('node_modules') && !file.includes('build')) {
        results = results.concat(walk(file));
      }
    } else { 
      if (file.endsWith('.js') || file.endsWith('.jsx')) results.push(file);
    }
  });
  return results;
}

const files = walk('./frontend/src');

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  let original = content;

  // Replacements
  content = content.replace(/['\"]\.\/App\.css['\"]/g, '"./styles/App.css"');
  content = content.replace(/['\"]\.\.\/App\.css['\"]/g, '"../styles/App.css"');
  content = content.replace(/['\"]\.\.\/\.\.\/App\.css['\"]/g, '"../../styles/App.css"');

  content = content.replace(/['\"]\.\/components\/Sidebar['\"]/g, '"./layouts/Sidebar"');
  content = content.replace(/['\"]\.\/components\/TopNavbar['\"]/g, '"./layouts/TopNavbar"');
  content = content.replace(/['\"]\.\.\/components\/Sidebar['\"]/g, '"../layouts/Sidebar"');
  content = content.replace(/['\"]\.\.\/components\/TopNavbar['\"]/g, '"../layouts/TopNavbar"');

  content = content.replace(/['\"]\.\/components\/auth\/LoginPage['\"]/g, '"./pages/auth/LoginPage"');
  content = content.replace(/['\"]\.\.\/components\/auth\/LoginPage['\"]/g, '"../pages/auth/LoginPage"');
  
  content = content.replace(/['\"]\.\/lib\/api['\"]/g, '"./services/api"');
  content = content.replace(/['\"]\.\.\/lib\/api['\"]/g, '"../services/api"');
  content = content.replace(/['\"]\.\.\/\.\.\/lib\/api['\"]/g, '"../../services/api"');

  content = content.replace(/['\"]\.\/context\/ThemeContext['\"]/g, '"./contexts/ThemeContext"');
  content = content.replace(/['\"]\.\.\/context\/ThemeContext['\"]/g, '"../contexts/ThemeContext"');
  content = content.replace(/['\"]\.\.\/\.\.\/context\/ThemeContext['\"]/g, '"../../contexts/ThemeContext"');

  content = content.replace(/['\"]\.\/constants\/activityTypes['\"]/g, '"./utilities/activityTypes"');
  content = content.replace(/['\"]\.\.\/constants\/activityTypes['\"]/g, '"../utilities/activityTypes"');
  content = content.replace(/['\"]\.\.\/\.\.\/constants\/activityTypes['\"]/g, '"../../utilities/activityTypes"');

  // Some components might still import AppHeader, just in case (though we deleted it)
  // content = content.replace(/['\"]\.\/components\/layout\/AppHeader['\"]/g, '"./layouts/TopNavbar"');

  if (content !== original) {
    fs.writeFileSync(file, content);
    console.log('Updated ' + file);
  }
});
console.log('Done.');
