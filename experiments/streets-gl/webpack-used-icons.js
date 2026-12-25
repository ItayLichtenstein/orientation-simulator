// Keeps only the icons that the source imports. react-icons puts a whole icon set in one file, and the minifier does not
// drop the rest: 4.5 MB of the engine's file were icons that nothing shows
const fs = require('fs');
const path = require('path');

const used = new Set();

for (const file of fs.readdirSync(path.join(__dirname, 'src/app/ui'), {recursive: true})) {
	if (file.endsWith('.tsx')) {
		const text = fs.readFileSync(path.join(__dirname, 'src/app/ui', file), 'utf8');

		for (const [, names] of text.matchAll(/import\s*{([^}]+)}\s*from\s*["']react-icons\/\w+["']/g)) {
			names.split(',').forEach(name => used.add(name.trim().split(' ')[0]));
		}
	}
}

module.exports = source => {
	const icons = source.match(/^export function \w+ ?\(props\) ?{[^\n]*(?:\n(?!export|module).*)*/gm) ?? [];
	const kept = icons.filter(icon => used.has(/function (\w+)/.exec(icon)[1]));

	if (icons.length < 100 || kept.length === 0) {
		throw new Error(`react-icons looks different from what is expected: ${icons.length} icons, ${kept.length} used`);
	}

	// An icon that is missing here is an error of the build ("export was not found")
	return `import {GenIcon} from '../lib';\n${kept.join('\n')}`;
};
