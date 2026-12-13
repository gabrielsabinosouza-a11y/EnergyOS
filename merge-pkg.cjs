const { execSync } = require('child_process');
const fs = require('fs');
const read = n => JSON.parse(execSync(`git show "5a0bc66^${n-1}:package.json"`, { encoding: 'utf8' }));
const ours = read(2), theirs = read(3);

for (const key in theirs) if (!(key in ours)) ours[key] = theirs[key];

for (const sec of ['scripts', 'dependencies', 'devDependencies']) {
  for (const [k, v] of Object.entries(theirs[sec] || {})) {
    ours[sec] = ours[sec] || {};
    const mine = ours[sec][k];
    if (mine === undefined) ours[sec][k] = v;
    else if (mine !== v && sec === 'scripts' && k === 'test')
      ours[sec][k] = [...new Set(`${mine} ${v}`.split(/\s+/))].join(' ');
    else if (mine !== v) console.log(`CHECK ${sec}.${k}: kept "${mine}", incoming "${v}"`);
  }
}
fs.writeFileSync('package.json', JSON.stringify(ours, null, 2) + '\n');
console.log(ours.scripts.test);

