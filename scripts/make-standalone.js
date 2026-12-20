/**
 * Folds the built app into a single .html file that opens by double-clicking.
 *
 *   npm run standalone
 *
 * Meant for sharing with someone who doesn't code: no Node, no terminal, no
 * npm install, and nothing to configure. They open the file and drag their
 * spreadsheet onto the page.
 *
 * Run `vite build --config vite.standalone.config.ts` first; the npm script
 * does both.
 */
import { readFileSync, writeFileSync, existsSync, rmSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const built = join(root, 'dist-standalone');
const output = join(root, 'budget-app.html');

if (!existsSync(join(built, 'index.html'))) {
  console.error('Nothing built yet. Run: npm run standalone');
  process.exit(1);
}

let html = readFileSync(join(built, 'index.html'), 'utf8');
const js = readFileSync(join(built, 'app.js'), 'utf8');
const css = existsSync(join(built, 'app.css'))
  ? readFileSync(join(built, 'app.css'), 'utf8')
  : '';

// Every replacement below passes a FUNCTION, never a string.
//
// In a string replacement, JavaScript treats $&, $', $` and $1 as special
// patterns. The bundle contains template literals, so it contains $` — and a
// string replacement expanded that into "everything before the match",
// splicing the whole document into the middle of the script. The page then
// died with "Uncaught SyntaxError". A function replacement is taken literally.
const inline = (text) => () => text;

// Inline the stylesheet in place of its <link>.
html = html.replace(
  /<link[^>]+rel="stylesheet"[^>]+href="\.\/app\.css"[^>]*>/,
  inline(`<style>\n${css}\n</style>`)
);

// Inline the bundle as a plain script, not a module: modules are blocked when
// a page is opened from a file:// URL.
//
// It has to go at the END of <body>, not where Vite put it. Vite emits the tag
// in <head> because `type="module"` is deferred until the DOM is ready. A plain
// script is not deferred — and `defer` is ignored on inline scripts — so left
// in <head> it would run before <div id="root"> exists, React would find
// nothing to mount to, and the page would come up blank.
//
// The bundle also has to survive being embedded in HTML: a literal "</script"
// anywhere inside it — even in a string — would close the tag early.
const embeddable = js.replace(/<\/script/gi, '<\\/script');

html = html.replace(/<script[^>]+src="\.\/app\.js"[^>]*><\/script>/, inline(''));
html = html.replace('</body>', inline(`  <script>\n${embeddable}\n</script>\n</body>`));

// The favicon is a separate file we aren't shipping; drop the dead reference
// so the browser doesn't log a 404.
html = html.replace(/<link[^>]+rel="icon"[^>]*>/, inline(''));

// A short note for whoever opens the file and looks at the source.
html = html.replace(
  '<head>',
  inline(`<head>
  <!--
    This is the whole app in one file. Open it in a browser and drag your
    budget spreadsheet onto the page. Nothing is uploaded anywhere: the file
    is read inside your own browser and never leaves your computer.
  -->`)
);

if (html.includes('./app.js') || html.includes('./app.css')) {
  console.error('Something is still referenced externally; the file would not work standalone.');
  process.exit(1);
}

// The script must come AFTER the element React mounts into, or the page opens
// blank. This shipped broken once; check it rather than trusting the replace.
const rootAt = html.indexOf('id="root"');
const scriptAt = html.indexOf('<script>');
if (rootAt === -1) {
  console.error('No #root element in the page — React would have nothing to mount to.');
  process.exit(1);
}
if (scriptAt < rootAt) {
  console.error('The script runs before #root exists, so the page would open blank.');
  process.exit(1);
}

// If a replacement pattern expanded, the document gets spliced into itself.
const doctypes = (html.match(/<!doctype html>/gi) ?? []).length;
if (doctypes !== 1) {
  console.error(`The page contains ${doctypes} doctypes; a replacement expanded and corrupted it.`);
  process.exit(1);
}

writeFileSync(output, html);
rmSync(built, { recursive: true, force: true });

const mb = (Buffer.byteLength(html) / 1024 / 1024).toFixed(2);
console.log(`Wrote ${output}  (${mb} MB, self-contained)`);
console.log('Open it by double-clicking, then drag a budget spreadsheet onto the page.');
