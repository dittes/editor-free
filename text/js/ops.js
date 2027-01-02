// ops.js
// Pure text operations for Text Studio: languages and the syntax tokenizer,
// the Myers diff engine (lines and characters) and unified patches, decoding
// and encoding bytes (UTF-8, UTF-8 with BOM, UTF-16 LE, ISO-8859-1/Windows-1252,
// LF/CRLF), formatters (JSON, XML, CSS, YAML), line and case transforms,
// encoders and hashes, statistics and outlines. Nothing here touches the DOM
// except the XML validator and HTML entity decoder, which use DOMParser.

// ─── Languages ────────────────────────────────────────────────────────────────

const words = s => new Set(s.split(/\s+/).filter(Boolean));

const JS_KW = 'break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await get set';
const TS_KW = `${JS_KW} abstract as declare enum implements interface keyof namespace private protected public readonly type is infer satisfies override module`;
const TS_TYPES = 'string number boolean any unknown never void object symbol bigint undefined Array Promise Record Partial Readonly Map Set';
const C_KW = 'auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while';
const C_TYPES = 'char double float int long short signed unsigned void bool size_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t FILE';
const CPP_KW = `${C_KW} alignas alignof catch class constexpr const_cast decltype delete dynamic_cast explicit export friend mutable namespace new noexcept operator private protected public reinterpret_cast static_assert static_cast template this throw try typeid typename using virtual co_await co_return co_yield concept requires override final`;
const JAVA_KW = 'abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try volatile while var record sealed permits yield';
const JAVA_TYPES = 'boolean byte char double float int long short void String Object Integer Long Double Boolean List Map Set';
const CS_KW = 'abstract as base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using virtual volatile while async await var dynamic record init get set value when where yield';
const CS_TYPES = 'bool byte char decimal double float int long object sbyte short string uint ulong ushort void';
const GO_KW = 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var';
const GO_TYPES = 'bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any';
const RUST_KW = 'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while macro_rules';
const RUST_TYPES = 'bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize String Vec Option Result Box';
const PY_KW = 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case';
const PY_BUILTIN = 'print len range int str float list dict set tuple bool open super isinstance enumerate zip map filter sorted min max sum abs any all type object self cls';
const PHP_KW = 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield';
const RUBY_KW = 'alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require attr_accessor attr_reader puts';
const KOTLIN_KW = 'as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while by catch constructor data enum finally get import init inline internal lateinit open override private protected public sealed set suspend companion';
const SWIFT_KW = 'associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch is super self Self throw throws try async await some any';
const LUA_KW = 'and break do else elseif end for function goto if in local not or repeat return then until while';
const R_KW = 'if else repeat while function for in next break library require return';
const SH_KW = 'if then else elif fi case esac for select while until do done in function time return exit break continue local export readonly declare unset shift';
const SH_BUILTIN = 'echo printf cd pwd ls cat grep sed awk find xargs test read source alias eval exec set trap mkdir rm cp mv chmod chown curl wget git sudo apt brew npm node python3 tar kill sleep';
const SQL_KW = 'select from where and or not insert into values update set delete create table view index drop alter add column primary key foreign references join inner left right full outer cross on as group by order having limit offset union all distinct case when then else end is null like in between exists asc desc default unique check constraint database schema if begin commit rollback transaction grant revoke returning with recursive over partition window cast coalesce count sum avg min max upper lower trigger procedure function replace truncate';
const SQL_TYPES = 'int integer bigint smallint tinyint decimal numeric float real double precision char varchar text nvarchar date time timestamp datetime boolean bool blob json jsonb uuid serial';
const DOCKER_KW = 'from run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild stopsignal healthcheck shell as';

/**
 * id, label, file extensions, tokenizer kind and options.
 * kind: 'c' = generic C-like/scripting tokenizer, others are special tokenizers.
 */
export const LANGUAGES = [
  { id: 'plain', label: 'Plain Text', ext: ['txt', 'text', 'log', 'nfo'], kind: 'plain' },
  { id: 'markdown', label: 'Markdown', ext: ['md', 'markdown', 'mdown', 'mkd'], kind: 'markdown' },
  { id: 'json', label: 'JSON', ext: ['json', 'jsonc', 'geojson', 'webmanifest', 'har', 'ipynb'], kind: 'c', strings: ['"'], keyStrings: true, lits: 'true false null', lineComment: ['//'], block: [['/*', '*/']], noIdent: true },
  { id: 'html', label: 'HTML', ext: ['html', 'htm', 'xhtml', 'vue', 'svelte'], kind: 'html' },
  { id: 'css', label: 'CSS', ext: ['css', 'scss', 'less', 'sass'], kind: 'css' },
  { id: 'javascript', label: 'JavaScript', ext: ['js', 'mjs', 'cjs', 'jsx'], kind: 'c', kw: JS_KW, lits: 'true false null undefined NaN Infinity', builtins: 'console window document Math JSON Object Array String Number Promise Date RegExp Error Map Set Symbol globalThis', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'", '`'], multiline: ['`'], regex: true, capsType: true, decorators: true },
  { id: 'typescript', label: 'TypeScript', ext: ['ts', 'tsx', 'mts', 'cts'], kind: 'c', kw: TS_KW, types: TS_TYPES, lits: 'true false null undefined NaN Infinity', builtins: 'console window document Math JSON Object Promise Date RegExp Error Map Set', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'", '`'], multiline: ['`'], regex: true, capsType: true, decorators: true },
  { id: 'python', label: 'Python', ext: ['py', 'pyw', 'pyi'], kind: 'c', kw: PY_KW, lits: 'True False None', builtins: PY_BUILTIN, lineComment: ['#'], strings: ['"', "'"], triple: true, decorators: true, capsType: true, prefixes: 'rbfuRBFU' },
  { id: 'sql', label: 'SQL', ext: ['sql', 'psql', 'mysql'], kind: 'c', kw: SQL_KW, types: SQL_TYPES, lits: 'true false null', lineComment: ['--', '#'], block: [['/*', '*/']], strings: ["'"], quotedIdents: ['"', '`'], ci: true, doubling: true },
  { id: 'xml', label: 'XML', ext: ['xml', 'svg', 'xsd', 'xsl', 'xslt', 'plist', 'rss', 'atom', 'csproj', 'xaml', 'kml', 'gpx', 'resx'], kind: 'xml' },
  { id: 'yaml', label: 'YAML', ext: ['yaml', 'yml'], kind: 'yaml' },
  { id: 'csv', label: 'CSV', ext: ['csv', 'tsv', 'tab', 'psv'], kind: 'csv' },
  { id: 'shell', label: 'Shell', ext: ['sh', 'bash', 'zsh', 'command', 'ksh', 'fish', 'env'], kind: 'c', kw: SH_KW, builtins: SH_BUILTIN, lits: 'true false', lineComment: ['#'], strings: ['"', "'"], vars: true, noEscapeIn: ["'"], shell: true },
  { id: 'c', label: 'C', ext: ['c', 'h'], kind: 'c', kw: C_KW, types: C_TYPES, lits: 'NULL true false', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'"], preproc: true },
  { id: 'cpp', label: 'C++', ext: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'ino'], kind: 'c', kw: CPP_KW, types: `${C_TYPES} string vector map auto std`, lits: 'nullptr NULL true false', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'"], preproc: true, capsType: true },
  { id: 'csharp', label: 'C#', ext: ['cs', 'csx'], kind: 'c', kw: CS_KW, types: CS_TYPES, lits: 'true false null', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'"], preproc: true, capsType: true, decorators: false },
  { id: 'java', label: 'Java', ext: ['java'], kind: 'c', kw: JAVA_KW, types: JAVA_TYPES, lits: 'true false null', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'"], capsType: true, decorators: true },
  { id: 'go', label: 'Go', ext: ['go'], kind: 'c', kw: GO_KW, types: GO_TYPES, lits: 'true false nil iota', builtins: 'append cap close copy delete len make new panic print println recover fmt', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'", '`'], multiline: ['`'], noEscapeIn: ['`'] },
  { id: 'rust', label: 'Rust', ext: ['rs'], kind: 'c', kw: RUST_KW, types: RUST_TYPES, lits: 'true false None Some Ok Err', lineComment: ['//'], block: [['/*', '*/']], strings: ['"'], capsType: true, macros: true },
  { id: 'php', label: 'PHP', ext: ['php', 'phtml'], kind: 'c', kw: PHP_KW, lits: 'true false null TRUE FALSE NULL', lineComment: ['//', '#'], block: [['/*', '*/']], strings: ['"', "'"], vars: true, capsType: true },
  { id: 'ruby', label: 'Ruby', ext: ['rb', 'rake', 'gemspec'], kind: 'c', kw: RUBY_KW, lits: 'true false nil', lineComment: ['#'], strings: ['"', "'"], capsType: true, symbols: true },
  { id: 'kotlin', label: 'Kotlin', ext: ['kt', 'kts'], kind: 'c', kw: KOTLIN_KW, types: 'Int Long Double Float Boolean String Char Unit Any List Map Set Array', lits: 'true false null', lineComment: ['//'], block: [['/*', '*/']], strings: ['"', "'"], capsType: true, decorators: true },
  { id: 'swift', label: 'Swift', ext: ['swift'], kind: 'c', kw: SWIFT_KW, types: 'Int Double Float Bool String Character Array Dictionary Set Optional Void', lits: 'true false nil', lineComment: ['//'], block: [['/*', '*/']], strings: ['"'], capsType: true, decorators: true },
  { id: 'lua', label: 'Lua', ext: ['lua'], kind: 'c', kw: LUA_KW, lits: 'true false nil', builtins: 'print pairs ipairs require table string math tostring tonumber type', lineComment: ['--'], strings: ['"', "'"] },
  { id: 'r', label: 'R', ext: ['r', 'rmd'], kind: 'c', kw: R_KW, lits: 'TRUE FALSE NULL NA Inf NaN T F', lineComment: ['#'], strings: ['"', "'"] },
  { id: 'ini', label: 'INI / TOML', ext: ['ini', 'toml', 'cfg', 'conf', 'properties', 'editorconfig', 'gitconfig'], kind: 'ini' },
  { id: 'dockerfile', label: 'Dockerfile', ext: ['dockerfile', 'containerfile'], kind: 'c', kw: DOCKER_KW, ci: true, lineComment: ['#'], strings: ['"', "'"], vars: true, firstWordOnly: true },
  { id: 'diff', label: 'Diff / Patch', ext: ['diff', 'patch'], kind: 'diffl' },
];

export const LANG = Object.fromEntries(LANGUAGES.map(l => [l.id, l]));
for (const l of LANGUAGES) {
  l.kwSet = words(l.kw || ''); l.typeSet = words(l.types || ''); l.litSet = words(l.lits || ''); l.builtinSet = words(l.builtins || '');
  if (l.ci) { l.kwSet = words((l.kw || '').toLowerCase()); l.typeSet = words((l.types || '').toLowerCase()); l.litSet = words((l.lits || '').toLowerCase()); }
}

const BASENAMES = { dockerfile: 'dockerfile', containerfile: 'dockerfile', makefile: 'shell', '.bashrc': 'shell', '.zshrc': 'shell', '.profile': 'shell', '.env': 'shell', '.gitignore': 'plain', '.editorconfig': 'ini', 'cmakelists.txt': 'plain' };

/** The language of a file name (extension first, then well-known names). */
export function languageForName(name = '') {
  const lower = name.toLowerCase().split(/[\\/]/).pop();
  if (BASENAMES[lower]) return BASENAMES[lower];
  if (lower.startsWith('dockerfile')) return 'dockerfile';
  const ext = lower.includes('.') ? lower.split('.').pop() : '';
  return LANGUAGES.find(l => l.ext.includes(ext))?.id || 'plain';
}

/** The default extension of a language. */
export const extFor = id => (id === 'dockerfile' ? '' : (LANG[id]?.ext[0] || 'txt'));

/** Guess the language of pasted text that has no file name. */
export function sniffLanguage(text) {
  const s = text.trimStart().slice(0, 4000);
  if (!s) return 'plain';
  if (/^[[{]/.test(s)) { try { JSON.parse(text); return 'json'; } catch { if (/^\{\s*"/.test(s) || /^\[\s*[{["\d]/.test(s)) return 'json'; } }
  if (/^<!doctype html|^<html[\s>]/i.test(s)) return 'html';
  if (/^<\?xml|^<[a-zA-Z][\w:.-]*[\s>]/.test(s)) return /<(div|p|span|body|head|script|a|ul|table)[\s>]/i.test(s) ? 'html' : 'xml';
  if (/^(diff --git|--- \S.*\n\+\+\+ |Index: )/.test(s)) return 'diff';
  if (/^#!.*\b(ba|z)?sh\b/.test(s)) return 'shell';
  if (/^#!.*python/.test(s)) return 'python';
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|WITH)\s/i.test(s) && /;\s*$/m.test(s)) return 'sql';
  if (/^(import |from \S+ import |def |class \w+[:(])/m.test(s) && /:\s*$/m.test(s)) return 'python';
  if (/^(const|let|var|function|import|export) /m.test(s) && /[;{}]/.test(s)) return 'javascript';
  if (/^[.#]?[\w-]+[^{\n]*\{[^}]*:[^}]*\}/m.test(s) && !/^\s*"/.test(s)) return 'css';
  if (/^#{1,6} \S/m.test(s) || /^\s*[-*] \[[ x]\] /m.test(s) || /\[[^\]]+\]\([^)]+\)/.test(s) || /^```/m.test(s)) return 'markdown';
  if (/^---\s*$/m.test(s) || /^[\w"'-]+:(\s|$)/m.test(s)) {
    const lines = s.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
    if (lines.length && lines.filter(l => /^\s*(- |[\w"' .-]+:(\s|$))/.test(l)).length / lines.length > 0.7) return 'yaml';
  }
  const first = s.split('\n').slice(0, 5);
  if (first.length >= 2 && first.every(l => l.split(',').length > 2 && l.split(',').length === first[0].split(',').length)) return 'csv';
  return 'plain';
}

// ─── Tokenizer ────────────────────────────────────────────────────────────────
// tokenizeLine(langId, text, state) → { tokens: [{t, c}], state }. A state is a
// short string carried from one line to the next (block comments, multi-line
// strings, HTML tags, fenced code…). Results are cached per (lang, state, text).

const isIdStart = ch => /[A-Za-z_$\u00c0-\uffff]/.test(ch);
const ID_RE = /[A-Za-z_$\u00c0-\uffff][\w$\u00c0-\uffff]*/y;
const NUM_RE = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)[a-zA-Z]{0,4}/y;

class Out {
  constructor() { this.tokens = []; }
  push(t, c = '') {
    if (!t) return;
    const last = this.tokens[this.tokens.length - 1];
    if (last && last.c === c) last.t += t; else this.tokens.push({ t, c });
  }
}

function scanString(line, i, delim, escapes = true, doubling = false) {
  const n = line.length;
  while (i < n) {
    const ch = line[i];
    if (escapes && ch === '\\') { i += 2; continue; }
    if (line.startsWith(delim, i)) {
      if (doubling && line.startsWith(delim, i + delim.length)) { i += delim.length * 2; continue; }
      return { end: i + delim.length, closed: true };
    }
    i++;
  }
  return { end: n, closed: false };
}

function lastSignificant(out) {
  for (let k = out.tokens.length - 1; k >= 0; k--) {
    const tk = out.tokens[k];
    if (tk.c === 'com') continue;
    const s = tk.t.trimEnd();
    if (!s) continue;
    return { c: tk.c, ch: s[s.length - 1], text: s };
  }
  return null;
}

function cLine(L, line, state) {
  const out = new Out();
  let i = 0;
  const n = line.length;
  // Carry-over from the previous line
  if (state) {
    if (state[0] === 'c') {
      const end = L.block[+state.slice(1)][1];
      const j = line.indexOf(end);
      if (j < 0) { out.push(line, 'com'); return { tokens: out.tokens, state }; }
      out.push(line.slice(0, j + end.length), 'com');
      i = j + end.length;
    } else if (state[0] === 's') {
      const d = state.slice(1);
      const r = scanString(line, 0, d, !(L.noEscapeIn || []).includes(d));
      out.push(line.slice(0, r.end), 'str');
      if (!r.closed) return { tokens: out.tokens, state };
      i = r.end;
    }
  }
  const firstNonSpace = line.search(/\S/);
  if (L.preproc && firstNonSpace >= 0 && line[firstNonSpace] === '#' && i <= firstNonSpace) {
    out.push(line.slice(i, firstNonSpace)); out.push(line.slice(firstNonSpace), 'meta');
    return { tokens: out.tokens, state: '' };
  }
  let wordIndex = 0;
  while (i < n) {
    const ch = line[i];
    // whitespace
    if (ch === ' ' || ch === '\t') { let j = i; while (j < n && (line[j] === ' ' || line[j] === '\t')) j++; out.push(line.slice(i, j)); i = j; continue; }
    // comments
    const lc = L.lineComment?.find(p => line.startsWith(p, i));
    if (lc && !(L.shell && lc === '#' && i > 0 && /\S/.test(line[i - 1]))) { out.push(line.slice(i), 'com'); return { tokens: out.tokens, state: '' }; }
    const bi = L.block ? L.block.findIndex(([a]) => line.startsWith(a, i)) : -1;
    if (bi >= 0) {
      const [a, b] = L.block[bi];
      const j = line.indexOf(b, i + a.length);
      if (j < 0) { out.push(line.slice(i), 'com'); return { tokens: out.tokens, state: `c${bi}` }; }
      out.push(line.slice(i, j + b.length), 'com'); i = j + b.length; continue;
    }
    // python triple-quoted strings (with optional prefixes like r, b, f)
    if (L.triple) {
      let p = i; while (p < n && p - i < 2 && L.prefixes.includes(line[p])) p++;
      const d = line.startsWith('"""', p) ? '"""' : line.startsWith("'''", p) ? "'''" : null;
      if (d && (p === i || !/\w/.test(line[i - 1] || ''))) {
        const r = scanString(line, p + 3, d, true);
        out.push(line.slice(i, r.end), 'str');
        if (!r.closed) return { tokens: out.tokens, state: `s${d}` };
        i = r.end; continue;
      }
      if (p > i && (line[p] === '"' || line[p] === "'") && !/\w/.test(line[i - 1] || '')) {
        const r = scanString(line, p + 1, line[p], !/[rR]/.test(line.slice(i, p)));
        out.push(line.slice(i, r.end), 'str'); i = r.end; continue;
      }
    }
    // strings
    if (L.strings?.includes(ch)) {
      const r = scanString(line, i + 1, ch, !(L.noEscapeIn || []).includes(ch), L.doubling);
      let cls = 'str';
      if (L.keyStrings && r.closed) { const rest = line.slice(r.end).trimStart(); if (rest[0] === ':') cls = 'prop'; }
      if (ch === "'" && (L.id === 'rust' || L.id === 'c' || L.id === 'cpp' || L.id === 'java' || L.id === 'csharp' || L.id === 'kotlin') && !r.closed) { out.push(ch, 'op'); i++; continue; }
      out.push(line.slice(i, r.end), cls);
      if (!r.closed && L.multiline?.includes(ch)) return { tokens: out.tokens, state: `s${ch}` };
      i = r.end; continue;
    }
    if (L.quotedIdents?.includes(ch)) {
      const r = scanString(line, i + 1, ch, false, true);
      out.push(line.slice(i, r.end), 'prop'); i = r.end; continue;
    }
    // variables ($x, ${x}, $1)
    if (L.vars && ch === '$') {
      let j = i + 1;
      if (line[j] === '{') { const k = line.indexOf('}', j); j = k < 0 ? n : k + 1; }
      else if (line[j] === '(') { out.push('$(', 'var'); i += 2; continue; }
      else { while (j < n && /[\w@#?*!$-]/.test(line[j]) && !(j > i + 1 && /[@#?*!$-]/.test(line[j]))) j++; }
      if (j > i + 1) { out.push(line.slice(i, j), 'var'); i = j; continue; }
    }
    // decorators / annotations
    if (L.decorators && ch === '@' && isIdStart(line[i + 1] || '')) {
      ID_RE.lastIndex = i + 1; const m = ID_RE.exec(line);
      let j = i + 1 + m[0].length; while (line[j] === '.' && isIdStart(line[j + 1] || '')) { ID_RE.lastIndex = j + 1; j += 1 + ID_RE.exec(line)[0].length; }
      out.push(line.slice(i, j), 'meta'); i = j; continue;
    }
    if (L.symbols && ch === ':' && isIdStart(line[i + 1] || '') && line[i - 1] !== ':') {
      ID_RE.lastIndex = i + 1; const m = ID_RE.exec(line); out.push(`:${m[0]}`, 'lit'); i += 1 + m[0].length; continue;
    }
    // numbers
    if (/[\d.]/.test(ch) && !(i > 0 && /[\w$]/.test(line[i - 1]))) {
      NUM_RE.lastIndex = i;
      const m = NUM_RE.exec(line);
      if (m && m[0] !== '.' && /\d/.test(m[0])) { out.push(m[0], 'num'); i += m[0].length; continue; }
    }
    if (ch === '-' && L.id === 'json' && /\d/.test(line[i + 1] || '')) { NUM_RE.lastIndex = i + 1; const m = NUM_RE.exec(line); out.push(`-${m[0]}`, 'num'); i += 1 + m[0].length; continue; }
    // regex literals (JS/TS)
    if (L.regex && ch === '/' && line[i + 1] !== '/' && line[i + 1] !== '*') {
      const prev = lastSignificant(out);
      const regexOk = !prev || (prev.c === 'kw' && /^(return|typeof|case|in|of|delete|void|throw|new|yield|await|else|do)$/.test(prev.text.split(/\s+/).pop())) || (prev.c !== 'num' && prev.c !== 'str' && /[(,=:[!&|?{};+\-*%<>~^]$/.test(prev.ch));
      if (regexOk) {
        let j = i + 1, cls = false, ok = false;
        while (j < n) {
          const c = line[j];
          if (c === '\\') { j += 2; continue; }
          if (c === '[') cls = true; else if (c === ']') cls = false;
          else if (c === '/' && !cls) { ok = true; j++; break; }
          j++;
        }
        if (ok) { while (j < n && /[a-z]/i.test(line[j])) j++; out.push(line.slice(i, j), 'regex'); i = j; continue; }
      }
    }
    // identifiers and keywords
    if (isIdStart(ch)) {
      ID_RE.lastIndex = i;
      const id = ID_RE.exec(line)[0];
      let j = i + id.length;
      if (L.id === 'ruby' && (line[j] === '?' || line[j] === '!')) j++;
      const word = line.slice(i, j);
      const key = L.ci ? word.toLowerCase() : word;
      let cls = '';
      if (L.noIdent) cls = L.litSet.has(key) ? 'lit' : '';
      else if (L.firstWordOnly) cls = wordIndex === 0 && L.kwSet.has(key) ? 'kw' : (L.kwSet.has(key) && key === 'as' ? 'kw' : '');
      else if (L.kwSet.has(key)) cls = 'kw';
      else if (L.litSet.has(key)) cls = 'lit';
      else if (L.typeSet.has(key)) cls = 'type';
      else if (L.builtinSet.has(key)) cls = 'builtin';
      else {
        const after = line.slice(j).trimStart();
        if (L.macros && line[j] === '!') { cls = 'fn'; j++; }
        else if (after[0] === '(' ) cls = 'fn';
        else if (L.capsType && /^[A-Z][a-z0-9]/.test(word) && line[i - 1] !== '.') cls = 'type';
        else if (line[i - 1] === '.' && (L.id === 'javascript' || L.id === 'typescript')) cls = 'prop';
        else if ((L.id === 'javascript' || L.id === 'typescript') && after[0] === ':' && after[1] !== ':' && /[{,]\s*$/.test(line.slice(0, i))) cls = 'prop';
      }
      out.push(line.slice(i, j), cls);
      wordIndex++;
      i = j; continue;
    }
    // operators and punctuation
    if ('{}[]()'.includes(ch)) { out.push(ch, 'punc'); i++; continue; }
    if (',;'.includes(ch)) { out.push(ch, 'punc'); i++; continue; }
    if ('+-*/%=<>!&|^~?:.@#\\'.includes(ch)) { out.push(ch, 'op'); i++; continue; }
    out.push(ch); i++;
  }
  return { tokens: out.tokens, state: '' };
}

function cssLine(line, state) {
  // state: "<depth>" or "<depth>c" inside a comment
  const out = new Out();
  let depth = parseInt(state) || 0;
  let inComment = state.endsWith('c');
  let i = 0;
  const n = line.length;
  let afterColon = false;
  while (i < n) {
    if (inComment) {
      const j = line.indexOf('*/', i);
      if (j < 0) { out.push(line.slice(i), 'com'); return { tokens: out.tokens, state: `${depth}c` }; }
      out.push(line.slice(i, j + 2), 'com'); i = j + 2; inComment = false; continue;
    }
    const ch = line[i];
    if (line.startsWith('/*', i)) { inComment = true; continue; }
    if (line.startsWith('//', i) && (i === 0 || /\s/.test(line[i - 1]))) { out.push(line.slice(i), 'com'); break; }
    if (ch === '"' || ch === "'") { const r = scanString(line, i + 1, ch); out.push(line.slice(i, r.end), 'str'); i = r.end; continue; }
    if (ch === '{') { depth++; afterColon = false; out.push(ch, 'punc'); i++; continue; }
    if (ch === '}') { depth = Math.max(0, depth - 1); afterColon = false; out.push(ch, 'punc'); i++; continue; }
    if (ch === ';') { afterColon = false; out.push(ch, 'punc'); i++; continue; }
    if (ch === ' ' || ch === '\t') { let j = i; while (j < n && /[ \t]/.test(line[j])) j++; out.push(line.slice(i, j)); i = j; continue; }
    if (ch === '@') { const m = /@[\w-]+/y; m.lastIndex = i; const r = m.exec(line); if (r) { out.push(r[0], 'kw'); i += r[0].length; continue; } }
    if (ch === '$' || (ch === '-' && line[i + 1] === '-')) { const m = /[$-]-?[\w-]+/y; m.lastIndex = i; const r = m.exec(line); if (r) { out.push(r[0], 'var'); i += r[0].length; continue; } }
    // inside a block: property: value
    const rest = line.slice(i);
    const nested = depth > 0 && !afterColon && /^[^;{}:]+\{/.test(rest);
    if (depth > 0 && !afterColon && !nested) {
      const m = /^[\w-]+(?=\s*:)/.exec(rest);
      if (m) { out.push(m[0], 'prop'); i += m[0].length; continue; }
      if (ch === ':') { afterColon = true; out.push(ch, 'punc'); i++; continue; }
    }
    if (depth > 0 && afterColon) {
      if (ch === '#') { const m = /#[\da-fA-F]{3,8}\b/y; m.lastIndex = i; const r = m.exec(line); if (r) { out.push(r[0], 'num'); i += r[0].length; continue; } }
      if (/[\d.-]/.test(ch) && !/[\w-]/.test(line[i - 1] || '')) { const m = /-?(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?/y; m.lastIndex = i; const r = m.exec(line); if (r) { out.push(r[0], 'num'); i += r[0].length; continue; } }
      if (line.startsWith('!important', i)) { out.push('!important', 'kw'); i += 10; continue; }
      const w = /[\w-]+/y; w.lastIndex = i; const r = w.exec(line);
      if (r) { const fn = line[i + r[0].length] === '('; out.push(r[0], fn ? 'fn' : 'lit'); i += r[0].length; continue; }
      out.push(ch, /[,()/]/.test(ch) ? 'punc' : ''); i++; continue;
    }
    // selectors
    const m = /[^{};,"'/@\s]+/y; m.lastIndex = i; const r = m.exec(line);
    if (r) {
      const sel = r[0];
      // split pseudo classes and ids/classes for a little more colour
      const parts = sel.split(/(?=[.#:[])/);
      for (const p of parts) out.push(p, p[0] === ':' ? 'kw' : p[0] === '.' || p[0] === '#' ? 'type' : p[0] === '[' ? 'attr' : 'tag');
      i += sel.length; continue;
    }
    out.push(ch, ch === ',' ? 'punc' : ''); i++;
  }
  return { tokens: out.tokens, state: `${depth}${inComment ? 'c' : ''}` };
}

// HTML and XML. States: '' text, 'C' comment, 'T<q>' inside a tag (q = open quote),
// 'Dx' cdata, 'J<inner>' script content, 'S<inner>' style content.
function markupLine(line, state, html) {
  const out = new Out();
  let i = 0;
  const n = line.length;
  let st = state || '';
  const embed = (kind, endTag) => {
    const j = line.toLowerCase().indexOf(endTag, i);
    const part = line.slice(i, j < 0 ? n : j);
    const inner = st.slice(1);
    const r = kind === 'J' ? cLine(LANG.javascript, part, inner) : cssLine(part, inner || '1');
    for (const tk of r.tokens) out.push(tk.t, tk.c);
    if (j < 0) { st = kind + r.state; i = n; return; }
    i = j; st = '';
  };
  while (i < n) {
    if (st[0] === 'J') { embed('J', '</script'); continue; }
    if (st[0] === 'S') { embed('S', '</style'); continue; }
    if (st === 'C') {
      const j = line.indexOf('-->', i);
      if (j < 0) { out.push(line.slice(i), 'com'); i = n; break; }
      out.push(line.slice(i, j + 3), 'com'); i = j + 3; st = ''; continue;
    }
    if (st === 'D') {
      const j = line.indexOf(']]>', i);
      if (j < 0) { out.push(line.slice(i), 'str'); i = n; break; }
      out.push(line.slice(i, j + 3), 'str'); i = j + 3; st = ''; continue;
    }
    if (st[0] === 'T') {
      // inside a tag: attributes until '>'
      const q = st[1];
      if (q === '"' || q === "'") {
        const j = line.indexOf(q, i);
        if (j < 0) { out.push(line.slice(i), 'str'); i = n; break; }
        out.push(line.slice(i, j + 1), 'str'); i = j + 1; st = `T${st.slice(2)}`; continue;
      }
      const tagName = st.slice(1);
      const ch = line[i];
      if (ch === '>' || (ch === '/' && line[i + 1] === '>') || (ch === '?' && line[i + 1] === '>')) {
        const end = ch === '>' ? 1 : 2;
        out.push(line.slice(i, i + end), 'tag'); i += end;
        st = '';
        if (html && ch === '>' && tagName === 'script') st = 'J';
        if (html && ch === '>' && tagName === 'style') st = 'S1';
        continue;
      }
      if (/\s/.test(ch)) { let j = i; while (j < n && /\s/.test(line[j])) j++; out.push(line.slice(i, j)); i = j; continue; }
      if (ch === '"' || ch === "'") { st = `T${ch}${tagName}`; out.push(ch, 'str'); i++; continue; }
      if (ch === '=') { out.push(ch, 'op'); i++; continue; }
      const m = /[^\s=>/"']+/y; m.lastIndex = i; const r = m.exec(line);
      if (r) {
        const prevEq = out.tokens.length && out.tokens[out.tokens.length - 1].c === 'op';
        out.push(r[0], prevEq ? 'str' : 'attr'); i += r[0].length; continue;
      }
      out.push(ch, 'tag'); i++; continue;
    }
    // text content
    const ch = line[i];
    if (line.startsWith('<!--', i)) { st = 'C'; out.push('<!--', 'com'); i += 4; continue; }
    if (line.startsWith('<![CDATA[', i)) { st = 'D'; out.push('<![CDATA[', 'str'); i += 9; continue; }
    if (ch === '<' && (line[i + 1] === '!' || line[i + 1] === '?')) {
      const m = /<[!?][\w-]*/y; m.lastIndex = i; const r = m.exec(line);
      out.push(r[0], 'meta'); i += r[0].length; st = 'T'; continue;
    }
    if (ch === '<' && /[A-Za-z/]/.test(line[i + 1] || '')) {
      const m = /<\/?[A-Za-z][\w:.-]*/y; m.lastIndex = i; const r = m.exec(line);
      if (r) {
        out.push(r[0], 'tag'); i += r[0].length;
        const name = r[0].replace(/[</]/g, '').toLowerCase();
        st = `T${r[0][1] === '/' ? '' : name}`; continue;
      }
    }
    if (ch === '&') { const m = /&(?:#\d+|#x[\da-fA-F]+|[A-Za-z][\w]*);/y; m.lastIndex = i; const r = m.exec(line); if (r) { out.push(r[0], 'lit'); i += r[0].length; continue; } }
    const j = line.slice(i + 1).search(/[<&]/);
    const end = j < 0 ? n : i + 1 + j;
    out.push(line.slice(i, end)); i = end;
  }
  return { tokens: out.tokens, state: st };
}

function inlineMarkdown(out, s) {
  const re = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|(\*\*|__)(?=\S)([\s\S]*?\S)\3|(\*|_)(?=\S)([\s\S]*?\S)\5(?![\w*])|(!?\[)([^\]]*)\]\(([^)\s]*)(\s+"[^"]*")?\)|~~(?=\S)([\s\S]*?\S)~~|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    out.push(s.slice(last, m.index));
    if (m[1]) out.push(m[0], 'code');
    else if (m[3]) out.push(m[0], 'strong');
    else if (m[5]) {
      if (m[5] === '_' && /\w/.test(s[m.index - 1] || '')) { out.push(m[0]); last = re.lastIndex; continue; }
      out.push(m[0], 'em');
    }
    else if (m[7]) { out.push(m[7], 'punc'); out.push(m[8], 'link'); out.push('](', 'punc'); out.push(m[9], 'url'); if (m[10]) out.push(m[10], 'str'); out.push(')', 'punc'); }
    else if (m[11] !== undefined) out.push(m[0], 'del');
    else out.push(m[0], 'url');
    last = re.lastIndex;
  }
  out.push(s.slice(last));
}

// Markdown. State: '' or 'F<fence>|<lang>|<innerState>' in fenced code, 'H<innerState>' in HTML blocks, 'Y' in front matter.
function markdownLine(line, state, lineNo) {
  const out = new Out();
  if (state[0] === 'F') {
    const [fence, lang, ...rest] = state.slice(1).split('|');
    const inner = rest.join('|');
    if (line.trim().startsWith(fence[0].repeat(fence.length)) && line.trim().replace(new RegExp(`^\\${fence[0]}+`), '').trim() === '') { out.push(line, 'meta'); return { tokens: out.tokens, state: '' }; }
    if (lang && LANG[lang] && lang !== 'markdown') {
      const r = tokenizeRaw(lang, line, inner);
      for (const tk of r.tokens) out.push(tk.t, tk.c || 'codeblock');
      return { tokens: out.tokens, state: `F${fence}|${lang}|${r.state}` };
    }
    out.push(line, 'codeblock');
    return { tokens: out.tokens, state };
  }
  if (state === 'Y') {
    if (/^(---|\.\.\.)\s*$/.test(line)) { out.push(line, 'meta'); return { tokens: out.tokens, state: '' }; }
    const r = yamlLine(line, '');
    return { tokens: r.tokens, state: 'Y' };
  }
  if (lineNo === 0 && /^---\s*$/.test(line)) { out.push(line, 'meta'); return { tokens: out.tokens, state: 'Y' }; }
  const fm = /^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(line);
  if (fm) {
    out.push(line, 'meta');
    const alias = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'shell', bash: 'shell', zsh: 'shell', yml: 'yaml', 'c++': 'cpp', 'c#': 'csharp', cs: 'csharp', rb: 'ruby', rs: 'rust', kt: 'kotlin', md: 'markdown', jsonc: 'json', toml: 'ini', docker: 'dockerfile', patch: 'diff', html: 'html', xml: 'xml', svg: 'xml', jsx: 'javascript', tsx: 'typescript', golang: 'go' };
    const lang = fm[3] ? (alias[fm[3].toLowerCase()] || (LANG[fm[3].toLowerCase()] ? fm[3].toLowerCase() : '')) : '';
    return { tokens: out.tokens, state: `F${fm[2]}|${lang}|` };
  }
  let m;
  if ((m = /^(\s{0,3})(#{1,6})(\s+.*|$)/.exec(line))) { out.push(m[1]); out.push(m[2], 'head'); out.push(m[3], 'head'); return { tokens: out.tokens, state: '' }; }
  if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push(line, 'meta'); return { tokens: out.tokens, state: '' }; }
  if (/^\s{0,3}(=+|-+)\s*$/.test(line) && line.trim()) { out.push(line, 'head'); return { tokens: out.tokens, state: '' }; }
  if ((m = /^(\s*>+\s?)(.*)$/.exec(line))) { out.push(m[1], 'quote'); const sub = new Out(); inlineMarkdown(sub, m[2]); for (const tk of sub.tokens) out.push(tk.t, tk.c || 'quote'); return { tokens: out.tokens, state: '' }; }
  if ((m = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s)?(.*)$/.exec(line))) { out.push(m[1]); out.push(m[2], 'list'); out.push(m[3]); if (m[4]) out.push(m[4], 'kw'); inlineMarkdown(out, m[5]); return { tokens: out.tokens, state: '' }; }
  if (/^ {4,}\S/.test(line) || /^\t/.test(line)) { out.push(line, 'codeblock'); return { tokens: out.tokens, state: '' }; }
  if ((m = /^\s*\[([^\]]+)\]:\s*(\S+)(.*)$/.exec(line))) { out.push(line.slice(0, line.indexOf(']') + 2), 'link'); out.push(line.slice(line.indexOf(']') + 2), 'url'); return { tokens: out.tokens, state: '' }; }
  if (/^\s*\|.*\|\s*$/.test(line)) {
    for (const part of line.split(/(\|)/)) { if (part === '|') out.push(part, 'punc'); else if (/^\s*:?-{2,}:?\s*$/.test(part)) out.push(part, 'punc'); else inlineMarkdown(out, part); }
    return { tokens: out.tokens, state: '' };
  }
  if (/^\s*<\/?[a-zA-Z][\w-]*[\s>/]/.test(line)) { const r = markupLine(line, '', true); return { tokens: r.tokens, state: '' }; }
  inlineMarkdown(out, line);
  return { tokens: out.tokens, state: '' };
}

function yamlScalar(out, s) {
  const m = /^(\s*)(.*?)(\s*)$/.exec(s);
  out.push(m[1]);
  const v = m[2];
  if (!v) { out.push(m[3]); return; }
  if (/^["']/.test(v)) out.push(v, 'str');
  else if (/^(true|false|yes|no|on|off|null|~)$/i.test(v)) out.push(v, 'lit');
  else if (/^[-+]?(\d[\d_]*(\.\d*)?([eE][-+]?\d+)?|0x[\da-fA-F]+|\.inf|\.nan)$/.test(v)) out.push(v, 'num');
  else if (/^[&*][\w-]+/.test(v)) { const a = /^[&*][\w-]+/.exec(v)[0]; out.push(a, 'var'); out.push(v.slice(a.length), 'str'); }
  else if (/^!!?\w+/.test(v)) { const a = /^!!?\w+/.exec(v)[0]; out.push(a, 'meta'); yamlScalar(out, v.slice(a.length)); }
  else if (/^[[{]/.test(v)) {
    for (const part of v.split(/([[\]{},:])/)) { if (/^[[\]{},:]$/.test(part)) out.push(part, 'punc'); else yamlScalar(out, part); }
  }
  else out.push(v, 'str');
  out.push(m[3]);
}

// YAML. State: '' or 'B<indent>' inside a block scalar (| or >).
function yamlLine(line, state) {
  const out = new Out();
  const indent = line.search(/\S/);
  if (state[0] === 'B') {
    const base = +state.slice(1);
    if (indent < 0 || indent > base) { out.push(line, 'str'); return { tokens: out.tokens, state }; }
  }
  if (indent < 0) { out.push(line); return { tokens: out.tokens, state: '' }; }
  // comments (a # at the start or after a space, outside quotes)
  let body = line, comment = '';
  { let q = null; for (let k = 0; k < line.length; k++) { const c = line[k]; if (q) { if (c === q) q = null; continue; } if (c === '"' || c === "'") { if (k === indent || /[\s:[{,-]/.test(line[k - 1])) q = c; continue; } if (c === '#' && (k === 0 || /\s/.test(line[k - 1]))) { body = line.slice(0, k); comment = line.slice(k); break; } } }
  if (/^(---|\.\.\.)\s*$/.test(body)) { out.push(body, 'meta'); out.push(comment, 'com'); return { tokens: out.tokens, state: '' }; }
  let rest = body, m, newState = '';
  out.push(rest.slice(0, indent)); rest = rest.slice(indent);
  while ((m = /^(-)(\s+|$)/.exec(rest))) { out.push(m[1], 'punc'); out.push(m[2]); rest = rest.slice(m[0].length); }
  if ((m = /^((?:"[^"]*"|'[^']*'|[^\s#'"{[][^:#]*?|<<))(\s*:)(\s|$)/.exec(rest))) {
    out.push(m[1], 'prop'); out.push(m[2], 'punc');
    rest = rest.slice(m[1].length + m[2].length);
  }
  if ((m = /^(\s*)([|>][-+]?\d*)(\s*)$/.exec(rest))) { out.push(m[1]); out.push(m[2], 'op'); out.push(m[3]); newState = `B${indent}`; }
  else yamlScalar(out, rest);
  out.push(comment, 'com');
  return { tokens: out.tokens, state: newState };
}

function iniLine(line) {
  const out = new Out();
  const t = line.trim();
  if (!t) { out.push(line); return { tokens: out.tokens, state: '' }; }
  if (t[0] === ';' || t[0] === '#') { out.push(line, 'com'); return { tokens: out.tokens, state: '' }; }
  let m;
  if ((m = /^(\s*)(\[\[?[^\]]*\]\]?)(.*)$/.exec(line))) { out.push(m[1]); out.push(m[2], 'head'); out.push(m[3], 'com'); return { tokens: out.tokens, state: '' }; }
  if ((m = /^(\s*)([^=:]+?)(\s*[=:]\s*)(.*)$/.exec(line))) {
    out.push(m[1]); out.push(m[2], 'prop'); out.push(m[3], 'op');
    const v = m[4];
    if (/^["']/.test(v)) out.push(v, 'str');
    else if (/^(true|false|yes|no|on|off)$/i.test(v.trim())) out.push(v, 'lit');
    else if (/^[-+]?\d[\d_.:eE+-]*$/.test(v.trim())) out.push(v, 'num');
    else if (/^[[{]/.test(v)) { const r = cLine(LANG.json, v, ''); for (const tk of r.tokens) out.push(tk.t, tk.c === 'prop' ? 'str' : tk.c); }
    else out.push(v, 'str');
    return { tokens: out.tokens, state: '' };
  }
  out.push(line);
  return { tokens: out.tokens, state: '' };
}

// CSV/TSV. State: '' or 'Q<col>' inside a quoted field that spans lines.
function csvLine(line, state, delim) {
  const out = new Out();
  let col = 0, i = 0, inQ = false;
  if (state[0] === 'Q') { col = +state.slice(1); inQ = true; }
  const n = line.length;
  let start = 0;
  const flush = end => { out.push(line.slice(start, end), `c${col % 6}`); start = end; };
  while (i < n) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') { if (line[i + 1] === '"') { i += 2; continue; } inQ = false; }
      i++; continue;
    }
    if (ch === '"') { inQ = true; i++; continue; }
    if (ch === delim) { flush(i); out.push(ch, 'punc'); start = i + 1; col++; i++; continue; }
    i++;
  }
  flush(n);
  return { tokens: out.tokens, state: inQ ? `Q${col}` : '' };
}

function diffLine(line) {
  const out = new Out();
  if (/^(\+\+\+|---)( |$)/.test(line) || /^(diff|index|new file|deleted file|similarity|rename|Index:|=+$)/.test(line)) out.push(line, 'head');
  else if (line.startsWith('@@')) { const m = /^(@@[^@]*@@)(.*)$/.exec(line); out.push(m ? m[1] : line, 'meta'); if (m) out.push(m[2], 'fn'); }
  else if (line[0] === '+') out.push(line, 'ins');
  else if (line[0] === '-') out.push(line, 'del');
  else if (line[0] === '\\') out.push(line, 'com');
  else out.push(line);
  return { tokens: out.tokens, state: '' };
}

function tokenizeRaw(lang, line, state, lineNo = 1) {
  const L = LANG[lang] || LANG.plain;
  switch (L.kind) {
    case 'plain': return { tokens: line ? [{ t: line, c: '' }] : [], state: '' };
    case 'c': return cLine(L, line, state);
    case 'css': return cssLine(line, state || '0');
    case 'html': return markupLine(line, state, true);
    case 'xml': return markupLine(line, state, false);
    case 'markdown': return markdownLine(line, state, lineNo);
    case 'yaml': return yamlLine(line, state);
    case 'ini': return iniLine(line);
    case 'csv': return csvLine(line, state, L._delim || ',');
    case 'diffl': return diffLine(line);
    default: return { tokens: [{ t: line, c: '' }], state: '' };
  }
}

const CACHE = new Map();
const CACHE_MAX = 40000;
const LONG_LINE = 20000;

/** Tokens of one line. Very long lines are left plain so the editor stays fast. */
export function tokenizeLine(lang, line, state = '', lineNo = 1, delim = ',') {
  if (line.length > LONG_LINE) return { tokens: [{ t: line, c: '' }], state };
  const key = `${lang}\u0001${lang === 'csv' ? delim : ''}\u0001${lineNo === 0 ? 0 : 1}\u0001${state}\u0001${line}`;
  let r = CACHE.get(key);
  if (r) return r;
  if (lang === 'csv') LANG.csv._delim = delim;
  try { r = tokenizeRaw(lang, line, state, lineNo); } catch (err) { console.warn('tokenizer', err); r = { tokens: [{ t: line, c: '' }], state: '' }; }
  if (CACHE.size > CACHE_MAX) CACHE.clear();
  CACHE.set(key, r);
  return r;
}

/** The state at the start of every line (array of strings, length = lines.length). */
export function lineStates(lang, lines, delim = ',') {
  const states = new Array(lines.length);
  let st = '';
  const plain = (LANG[lang] || LANG.plain).kind === 'plain';
  for (let i = 0; i < lines.length; i++) {
    states[i] = st;
    if (!plain) st = tokenizeLine(lang, lines[i], st, i, delim).state;
  }
  return states;
}

/** The states after a change of a few lines: only the lines whose start state changes are read again. */
export function spliceStates(lang, lines, old, { line, removed, added }) {
  let st = old[line];
  const states = added === removed ? old : old.slice(0, line).concat(new Array(added), old.slice(line + removed));
  if ((LANG[lang] || LANG.plain).kind === 'plain') return states.fill('', line, line + added);
  for (let i = line; i < lines.length; i++) {
    if (i >= line + added && states[i] === st) break;
    states[i] = st;
    st = tokenizeLine(lang, lines[i], st, i, ',').state;
  }
  return states;
}

export const csvDelimiter = (name = '', text = '') => {
  if (/\.(tsv|tab)$/i.test(name)) return '\t';
  if (/\.psv$/i.test(name)) return '|';
  const first = text.slice(0, 2000).split('\n')[0] || '';
  const counts = [[',', 0], [';', 0], ['\t', 0], ['|', 0]].map(([d]) => [d, first.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
};

export const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * HTML for a list of tokens, with extra decorations: [{from, to, cls}] in
 * column offsets (they may overlap tokens; later ones nest inside).
 */
export function tokensToHtml(tokens, decos) {
  if (!decos || !decos.length) {
    let h = '';
    for (const tk of tokens) h += tk.c ? `<span class="tk-${tk.c}">${escapeHtml(tk.t)}</span>` : escapeHtml(tk.t);
    return h;
  }
  // Split at every decoration boundary
  const cuts = new Set();
  for (const d of decos) { cuts.add(d.from); cuts.add(d.to); }
  let h = '', pos = 0;
  for (const tk of tokens) {
    const end = pos + tk.t.length;
    let a = pos;
    const inner = [...cuts].filter(c => c > pos && c < end).sort((x, y) => x - y);
    for (const b of [...inner, end]) {
      const piece = tk.t.slice(a - pos, b - pos);
      const cls = decos.filter(d => d.from <= a && d.to >= b && d.to > d.from).map(d => d.cls);
      let s = escapeHtml(piece);
      if (tk.c) s = `<span class="tk-${tk.c}">${s}</span>`;
      if (cls.length) s = `<span class="${cls.join(' ')}">${s}</span>`;
      h += s;
      a = b;
    }
    pos = end;
  }
  // zero-width decorations at the end of the line (e.g. a caret marker)
  for (const d of decos) if (d.from === d.to && d.from >= pos) h += `<span class="${d.cls}"></span>`;
  return h;
}

// ─── Myers diff ───────────────────────────────────────────────────────────────
// diffSeq(a, b) compares two arrays of numbers (hashed lines or char codes)
// and returns runs [{op: 0 | -1 | 1, n}] (0 = equal, -1 = only in a, 1 = only in b).
// It uses the linear-space bisection of Myers' O(ND) algorithm, so large
// inputs work, with a time limit that falls back to delete+insert.

function pushRun(runs, op, n) {
  if (!n) return;
  const last = runs[runs.length - 1];
  if (last && last.op === op) last.n += n; else runs.push({ op, n });
}

export function diffSeq(a, b, deadline = Date.now() + 3000) {
  const runs = [];
  diffRange(a, 0, a.length, b, 0, b.length, runs, deadline);
  // Normalise: within a change block put deletions before insertions
  const out = [];
  for (let i = 0; i < runs.length; i++) {
    if (runs[i].op === 0) { pushRun(out, 0, runs[i].n); continue; }
    let del = 0, ins = 0;
    while (i < runs.length && runs[i].op !== 0) { if (runs[i].op < 0) del += runs[i].n; else ins += runs[i].n; i++; }
    i--;
    pushRun(out, -1, del); pushRun(out, 1, ins);
  }
  return out;
}

function diffRange(a, a0, a1, b, b0, b1, runs, deadline) {
  // common prefix
  let p = 0;
  while (a0 + p < a1 && b0 + p < b1 && a[a0 + p] === b[b0 + p]) p++;
  pushRun(runs, 0, p);
  a0 += p; b0 += p;
  // common suffix
  let s = 0;
  while (a1 - s > a0 && b1 - s > b0 && a[a1 - s - 1] === b[b1 - s - 1]) s++;
  a1 -= s; b1 -= s;
  if (a0 === a1) pushRun(runs, 1, b1 - b0);
  else if (b0 === b1) pushRun(runs, -1, a1 - a0);
  else {
    const mid = bisect(a, a0, a1, b, b0, b1, deadline);
    if (!mid) { pushRun(runs, -1, a1 - a0); pushRun(runs, 1, b1 - b0); }
    else {
      diffRange(a, a0, a0 + mid[0], b, b0, b0 + mid[1], runs, deadline);
      diffRange(a, a0 + mid[0], a1, b, b0 + mid[1], b1, runs, deadline);
    }
  }
  pushRun(runs, 0, s);
}

function bisect(a, a0, a1, b, b0, b1, deadline) {
  const n = a1 - a0, m = b1 - b0;
  const maxD = Math.ceil((n + m) / 2);
  const off = maxD, len = 2 * maxD + 2;
  const v1 = new Int32Array(len).fill(-1), v2 = new Int32Array(len).fill(-1);
  v1[off + 1] = 0; v2[off + 1] = 0;
  const delta = n - m;
  const front = delta % 2 !== 0;
  let k1start = 0, k1end = 0, k2start = 0, k2end = 0;
  for (let d = 0; d < maxD; d++) {
    if ((d & 15) === 0 && Date.now() > deadline) return null;
    for (let k1 = -d + k1start; k1 <= d - k1end; k1 += 2) {
      const k1o = off + k1;
      let x1 = (k1 === -d || (k1 !== d && v1[k1o - 1] < v1[k1o + 1])) ? v1[k1o + 1] : v1[k1o - 1] + 1;
      let y1 = x1 - k1;
      while (x1 < n && y1 < m && a[a0 + x1] === b[b0 + y1]) { x1++; y1++; }
      v1[k1o] = x1;
      if (x1 > n) k1end += 2;
      else if (y1 > m) k1start += 2;
      else if (front) {
        const k2o = off + delta - k1;
        if (k2o >= 0 && k2o < len && v2[k2o] !== -1 && x1 >= n - v2[k2o]) return [x1, y1];
      }
    }
    for (let k2 = -d + k2start; k2 <= d - k2end; k2 += 2) {
      const k2o = off + k2;
      let x2 = (k2 === -d || (k2 !== d && v2[k2o - 1] < v2[k2o + 1])) ? v2[k2o + 1] : v2[k2o - 1] + 1;
      let y2 = x2 - k2;
      while (x2 < n && y2 < m && a[a1 - x2 - 1] === b[b1 - y2 - 1]) { x2++; y2++; }
      v2[k2o] = x2;
      if (x2 > n) k2end += 2;
      else if (y2 > m) k2start += 2;
      else if (!front) {
        const k1o = off + delta - k2;
        if (k1o >= 0 && k1o < len && v1[k1o] !== -1) {
          const x1 = v1[k1o], y1 = off + x1 - k1o;
          if (x1 >= n - x2) return [x1, y1];
        }
      }
    }
  }
  return null;
}

/** Split text into lines; also tells whether it ended with a newline. */
export function splitLines(text) {
  const lines = text.split('\n');
  const eolAtEnd = lines.length > 1 && lines[lines.length - 1] === '';
  if (eolAtEnd) lines.pop();
  if (text === '') return { lines: [], eolAtEnd: false };
  return { lines, eolAtEnd };
}

const normWs = s => s.replace(/\s+/g, '');

/**
 * Line diff of two texts. Returns
 *   { rows: [{type: 'eq'|'del'|'ins'|'mod', a: lineIdx|null, b: lineIdx|null, aText, bText, aMarks, bMarks}],
 *     stats: {added, removed, changed, unchanged}, aLines, bLines, identical }
 * Paired deletions and insertions become 'mod' rows with character-level marks.
 */
export function diffTexts(left, right, { ignoreWhitespace = false, charLevel = true } = {}) {
  const A = splitLines(left.replace(/\r\n?/g, '\n')), B = splitLines(right.replace(/\r\n?/g, '\n'));
  const ids = new Map();
  const id = (s, last, eol) => {
    let k = ignoreWhitespace ? normWs(s) : s;
    if (last && !eol && !ignoreWhitespace) k += '\u0000noeol';
    let v = ids.get(k);
    if (v === undefined) { v = ids.size; ids.set(k, v); }
    return v;
  };
  const ha = A.lines.map((s, i) => id(s, i === A.lines.length - 1, A.eolAtEnd));
  const hb = B.lines.map((s, i) => id(s, i === B.lines.length - 1, B.eolAtEnd));
  const runs = diffSeq(ha, hb);
  const rows = [];
  let ai = 0, bi = 0;
  const stats = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (run.op === 0) {
      for (let k = 0; k < run.n; k++) {
        const aT = A.lines[ai], bT = B.lines[bi];
        if (ignoreWhitespace && aT !== bT) rows.push({ type: 'ws', a: ai, b: bi, aText: aT, bText: bT });
        else rows.push({ type: 'eq', a: ai, b: bi, aText: aT, bText: bT });
        ai++; bi++; stats.unchanged++;
      }
      continue;
    }
    let del = 0, ins = 0;
    if (run.op < 0) { del = run.n; if (runs[r + 1]?.op > 0) { ins = runs[r + 1].n; r++; } }
    else ins = run.n;
    const pairs = Math.min(del, ins);
    const delRows = [], insRows = [];
    for (let k = 0; k < del; k++) delRows.push(ai + k);
    for (let k = 0; k < ins; k++) insRows.push(bi + k);
    // Pair lines in order; only similar lines get character marks
    for (let k = 0; k < Math.max(del, ins); k++) {
      if (k < pairs) {
        const aT = A.lines[delRows[k]], bT = B.lines[insRows[k]];
        const row = { type: 'mod', a: delRows[k], b: insRows[k], aText: aT, bText: bT };
        if (charLevel) {
          const cm = charDiff(aT, bT);
          if (cm.similar) { row.aMarks = cm.a; row.bMarks = cm.b; }
        }
        rows.push(row); stats.changed++;
      } else if (k < del) { rows.push({ type: 'del', a: delRows[k], b: null, aText: A.lines[delRows[k]] }); stats.removed++; }
      else { rows.push({ type: 'ins', a: null, b: insRows[k], bText: B.lines[insRows[k]] }); stats.added++; }
    }
    ai += del; bi += ins;
  }
  return { rows, stats, aLines: A.lines.length, bLines: B.lines.length, identical: left === right, eolA: A.eolAtEnd, eolB: B.eolAtEnd };
}

/** Character-level difference of two lines: ranges [[from, to]] changed on each side. */
export function charDiff(a, b) {
  if (a.length * b.length > 4e6) return { a: [[0, a.length]], b: [[0, b.length]], similar: false };
  const ca = Array.from(a, c => c.charCodeAt(0)), cb = Array.from(b, c => c.charCodeAt(0));
  let runs = diffSeq(ca, cb, Date.now() + 200);
  // Semantic cleanup: tiny equalities between changes are absorbed, so the
  // marks show whole changed words rather than scattered letters.
  const cleaned = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.op === 0 && r.n <= 2 && i > 0 && i < runs.length - 1 && cleaned.length) {
      pushRun(cleaned, -1, r.n); pushRun(cleaned, 1, r.n); continue;
    }
    pushRun(cleaned, r.op, r.n);
  }
  // re-normalise deletion/insertion order inside merged blocks
  runs = [];
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i].op === 0) { pushRun(runs, 0, cleaned[i].n); continue; }
    let d = 0, s = 0;
    while (i < cleaned.length && cleaned[i].op !== 0) { if (cleaned[i].op < 0) d += cleaned[i].n; else s += cleaned[i].n; i++; }
    i--; pushRun(runs, -1, d); pushRun(runs, 1, s);
  }
  const am = [], bm = [];
  let ai = 0, bi = 0, same = 0;
  for (const r of runs) {
    if (r.op === 0) { ai += r.n; bi += r.n; same += r.n; }
    else if (r.op < 0) { am.push([ai, ai + r.n]); ai += r.n; }
    else { bm.push([bi, bi + r.n]); bi += r.n; }
  }
  const longest = Math.max(a.length, b.length) || 1;
  return { a: am, b: bm, similar: same / longest >= 0.3 || (a.trim() === '' || b.trim() === '') === false && same >= 3 && same / longest > 0.15 };
}

/**
 * Unified diff (patch) of two texts with `context` lines around changes, in
 * the format of `diff -u` / git, including "\ No newline at end of file".
 */
export function unifiedDiff(left, right, { nameA = 'a', nameB = 'b', context = 3, ignoreWhitespace = false } = {}) {
  const d = diffTexts(left, right, { ignoreWhitespace, charLevel: false });
  const A = splitLines(left.replace(/\r\n?/g, '\n')), B = splitLines(right.replace(/\r\n?/g, '\n'));
  // Flatten rows into edit script lines: ' ', '-', '+'
  const script = [];
  for (const r of d.rows) {
    if (r.type === 'eq' || r.type === 'ws') script.push({ k: ' ', a: r.a, b: r.b });
    else {
      if (r.a !== null && r.a !== undefined) script.push({ k: '-', a: r.a });
      if (r.b !== null && r.b !== undefined) script.push({ k: '+', b: r.b });
    }
  }
  // mod rows interleave -,+ pairs; reorder each change block to all '-' then all '+'
  const ordered = [];
  for (let i = 0; i < script.length; i++) {
    if (script[i].k === ' ') { ordered.push(script[i]); continue; }
    const block = [];
    while (i < script.length && script[i].k !== ' ') block.push(script[i++]);
    i--;
    ordered.push(...block.filter(x => x.k === '-'), ...block.filter(x => x.k === '+'));
  }
  const changes = ordered.map((x, i) => (x.k !== ' ' ? i : -1)).filter(i => i >= 0);
  if (!changes.length) return '';
  let out = `--- ${nameA}\n+++ ${nameB}\n`;
  let i = 0;
  while (i < changes.length) {
    let start = Math.max(0, changes[i] - context);
    let end = Math.min(ordered.length, changes[i] + context + 1);
    while (i + 1 < changes.length && changes[i + 1] - context <= end) { i++; end = Math.min(ordered.length, changes[i] + context + 1); }
    i++;
    const hunk = ordered.slice(start, end);
    // starting line numbers
    let aStart = null, bStart = null;
    for (let k = start; k < ordered.length && (aStart === null || bStart === null); k++) {
      if (aStart === null && ordered[k].a !== undefined) aStart = ordered[k].a;
      if (bStart === null && ordered[k].b !== undefined) bStart = ordered[k].b;
    }
    const aCount = hunk.filter(x => x.k !== '+').length, bCount = hunk.filter(x => x.k !== '-').length;
    // empty side: the line *before* the hunk (diff -u convention)
    const aBefore = ordered.slice(0, start).filter(x => x.k !== '+').length;
    const bBefore = ordered.slice(0, start).filter(x => x.k !== '-').length;
    const aNum = aCount ? (aStart ?? aBefore) + 1 : aBefore;
    const bNum = bCount ? (bStart ?? bBefore) + 1 : bBefore;
    const range = (n, c) => (c === 1 ? `${n}` : `${n},${c}`);
    out += `@@ -${range(aNum, aCount)} +${range(bNum, bCount)} @@\n`;
    for (const x of hunk) {
      if (x.k === ' ') {
        out += ` ${A.lines[x.a]}\n`;
        const lastA = x.a === A.lines.length - 1 && !A.eolAtEnd, lastB = x.b === B.lines.length - 1 && !B.eolAtEnd;
        if (lastA || lastB) out += '\\ No newline at end of file\n';
      } else if (x.k === '-') {
        out += `-${A.lines[x.a]}\n`;
        if (x.a === A.lines.length - 1 && !A.eolAtEnd) out += '\\ No newline at end of file\n';
      } else {
        out += `+${B.lines[x.b]}\n`;
        if (x.b === B.lines.length - 1 && !B.eolAtEnd) out += '\\ No newline at end of file\n';
      }
    }
  }
  return out;
}

// ─── Decoding and encoding ────────────────────────────────────────────────────

export const ENCODINGS = [
  ['utf-8', 'UTF-8'],
  ['utf-8-bom', 'UTF-8 with BOM'],
  ['utf-16le', 'UTF-16 LE'],
  ['iso-8859-1', 'Western (ISO-8859-1)'],
];
export const encodingLabel = id => ENCODINGS.find(e => e[0] === id)?.[1] || id;

// Windows-1252 differs from ISO-8859-1 only in 0x80–0x9F; we read and write
// those bytes the way Windows does, which keeps every byte round-trip exact.
const CP1252 = [0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178];
const CP1252_REV = new Map(CP1252.map((c, i) => [c, 0x80 + i]));

function decodeLatin(bytes) {
  let s = '';
  const CH = 8192;
  for (let i = 0; i < bytes.length; i += CH) {
    const part = bytes.subarray(i, i + CH);
    const codes = new Array(part.length);
    for (let k = 0; k < part.length; k++) { const b = part[k]; codes[k] = b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80] : b; }
    s += String.fromCharCode(...codes);
  }
  return s;
}

/** Does it look like a binary file (not text)? */
export function looksBinary(bytes) {
  const n = Math.min(bytes.length, 8192);
  if (!n) return false;
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return false;
  if (utf16Guess(bytes)) return false;
  let zeros = 0, ctrl = 0;
  for (let i = 0; i < n; i++) { const b = bytes[i]; if (b === 0) zeros++; else if (b < 8 || (b > 13 && b < 32 && b !== 27)) ctrl++; }
  return zeros > 0 || ctrl / n > 0.1;
}

function utf16Guess(bytes) {
  const n = Math.min(bytes.length, 4096) & ~1;
  if (n < 4) return null;
  let evenZ = 0, oddZ = 0;
  for (let i = 0; i < n; i += 2) { if (bytes[i] === 0) evenZ++; if (bytes[i + 1] === 0) oddZ++; }
  if (oddZ / (n / 2) > 0.4 && evenZ / (n / 2) < 0.05) return 'le';
  if (evenZ / (n / 2) > 0.4 && oddZ / (n / 2) < 0.05) return 'be';
  return null;
}

/**
 * Bytes → { text (with \n line endings), encoding, eol, mixedEol, hadBom }.
 */
export function decodeBytes(bytes) {
  let text, encoding;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) { text = new TextDecoder('utf-8').decode(bytes.subarray(3)); encoding = 'utf-8-bom'; }
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) { text = new TextDecoder('utf-16le').decode(bytes.subarray(2)); encoding = 'utf-16le'; }
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) { text = new TextDecoder('utf-16be').decode(bytes.subarray(2)); encoding = 'utf-16le'; }
  else {
    const g = utf16Guess(bytes);
    if (g) { text = new TextDecoder(g === 'le' ? 'utf-16le' : 'utf-16be').decode(bytes); encoding = 'utf-16le'; }
    else {
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); encoding = 'utf-8'; }
      catch { text = decodeLatin(bytes); encoding = 'iso-8859-1'; }
    }
  }
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/(^|[^\r])\n/g) || []).length;
  const cr = (text.match(/\r(?!\n)/g) || []).length;
  const eol = crlf > lf + cr ? '\r\n' : '\n';
  const mixed = [crlf, lf, cr].filter(Boolean).length > 1;
  return { text: text.replace(/\r\n?/g, '\n'), encoding, eol, mixedEol: mixed, hadBom: encoding === 'utf-8-bom' };
}

/** Characters the encoding cannot store (only ISO-8859-1 has any). */
export function unencodable(text, encoding) {
  if (encoding !== 'iso-8859-1') return { count: 0, sample: [] };
  let count = 0;
  const sample = new Set();
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c <= 0xff && !(c >= 0x80 && c <= 0x9f && !CP1252_REV.has(c) && ![0x81, 0x8d, 0x8f, 0x90, 0x9d].includes(c))) continue;
    if (CP1252_REV.has(c)) continue;
    count++;
    if (sample.size < 8) sample.add(ch);
  }
  return { count, sample: [...sample] };
}

/** Text (with \n) → bytes in the chosen encoding and line endings. */
export function encodeText(text, encoding = 'utf-8', eol = '\n') {
  const s = eol === '\n' ? text : text.replace(/\n/g, eol);
  if (encoding === 'utf-8' || encoding === 'utf-8-bom') {
    const body = new TextEncoder().encode(s);
    if (encoding === 'utf-8') return body;
    const out = new Uint8Array(body.length + 3);
    out.set([0xef, 0xbb, 0xbf]); out.set(body, 3);
    return out;
  }
  if (encoding === 'utf-16le') {
    const out = new Uint8Array(2 + s.length * 2);
    out[0] = 0xff; out[1] = 0xfe;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[2 + i * 2] = c & 0xff; out[3 + i * 2] = c >> 8; }
    return out;
  }
  if (encoding === 'iso-8859-1') {
    const out = [];
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (CP1252_REV.has(c)) out.push(CP1252_REV.get(c));
      else if (c <= 0xff) out.push(c);
      else out.push(0x3f);
    }
    return Uint8Array.from(out);
  }
  throw new Error(`Unknown encoding ${encoding}`);
}

export const eolLabel = eol => (eol === '\r\n' ? 'CRLF' : 'LF');

// ─── Formatters ───────────────────────────────────────────────────────────────

export class FormatError extends Error {
  constructor(message, line, column, pos, params = null, raw = false) { super(message); this.line = line; this.column = column; this.pos = pos; this.params = params; this.raw = raw; }
}

/** Marks "the end of the text" in error parameters (translated by the UI). */
export const END = '\u0000end';

export function lineColAt(text, pos) {
  let line = 1, last = -1;
  for (let i = 0; i < pos && i < text.length; i++) if (text.charCodeAt(i) === 10) { line++; last = i; }
  return { line, column: pos - last };
}

/**
 * Strict JSON parser that keeps the exact text of numbers and strings and the
 * order of keys, so formatting never changes values (big numbers, duplicate
 * keys, -0, 1.0 stay as written). Throws FormatError with line and column.
 */
export function parseJsonTree(text) {
  let i = 0;
  const n = text.length;
  let comma = 0;
  const fail = (msg, at = i, params = null) => { const lc = lineColAt(text, at); throw new FormatError(msg, lc.line, lc.column, at, params); };
  const ws = () => {
    for (;;) {
      while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++;
      if (text[i] === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) fail('Comments are not allowed in JSON');
      return;
    }
  };
  const describe = ch => (ch === undefined ? END : `“${ch}”`);
  const str = () => {
    const start = i;
    if (text[i] === "'") fail('Strings must use double quotes in JSON');
    i++;
    while (i < n) {
      const c = text[i];
      if (c === '"') { i++; return text.slice(start, i); }
      if (c === '\\') {
        const e = text[i + 1];
        if (e === 'u') { if (!/^[\da-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail('Invalid \\u escape in string', i); i += 6; continue; }
        if (!'"\\/bfnrt'.includes(e)) fail('Invalid escape {esc} in string', i, { esc: `\\${e ?? ''}` });
        i += 2; continue;
      }
      if (c === '\n') fail('Unterminated string (line break inside a string)', start);
      if (c.charCodeAt(0) < 0x20) fail('Control character inside a string must be escaped', i);
      i++;
    }
    fail('Unterminated string', start);
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === '{') {
      const start = i; i++;
      const entries = [];
      ws();
      if (text[i] === '}') { i++; return { type: 'object', entries, start }; }
      for (;;) {
        ws();
        if (text[i] !== '"') {
          if (text[i] === '}') fail('Trailing comma before “}” is not allowed in JSON', comma);
          if (text[i] === "'") fail('Keys must use double quotes in JSON');
          if (/[A-Za-z_$]/.test(text[i] || '')) fail('Keys must be in double quotes');
          fail('Expected a key in double quotes but found {found}', i, { found: describe(text[i]) });
        }
        const keyAt = i;
        const key = str();
        ws();
        if (text[i] !== ':') fail('Expected “:” after the key {key} but found {found}', i, { key, found: describe(text[i]) });
        i++;
        const v = value();
        entries.push({ key, value: v, at: keyAt });
        ws();
        if (text[i] === ',') { comma = i; i++; continue; }
        if (text[i] === '}') { i++; return { type: 'object', entries, start }; }
        fail('Expected “,” or “}” but found {found}', i, { found: describe(text[i]) });
      }
    }
    if (c === '[') {
      const start = i; i++;
      const items = [];
      ws();
      if (text[i] === ']') { i++; return { type: 'array', items, start }; }
      for (;;) {
        ws();
        if (text[i] === ']') fail('Trailing comma before “]” is not allowed in JSON', comma);
        items.push(value());
        ws();
        if (text[i] === ',') { comma = i; i++; continue; }
        if (text[i] === ']') { i++; return { type: 'array', items, start }; }
        fail('Expected “,” or “]” but found {found}', i, { found: describe(text[i]) });
      }
    }
    if (c === '"' || c === "'") return { type: 'raw', raw: str() };
    const m = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    m.lastIndex = i;
    const r = m.exec(text);
    if (r && r[0] && r[0] !== '-') {
      i += r[0].length;
      if (/[\w.]/.test(text[i] || '')) fail('Invalid number {num}', i - r[0].length, { num: r[0] + text[i] });
      return { type: 'raw', raw: r[0] };
    }
    for (const w of ['true', 'false', 'null']) if (text.startsWith(w, i)) { i += w.length; return { type: 'raw', raw: w }; }
    if (/^(NaN|Infinity|-Infinity|undefined)/.test(text.slice(i))) fail('{word} is not valid JSON', i, { word: /^\S+?(?=[\s,\]}]|$)/.exec(text.slice(i))?.[0] });
    if (c === undefined) fail('Unexpected end of the text');
    fail('Unexpected {found}', i, { found: describe(c) });
  };
  ws();
  if (i >= n) fail('The text is empty');
  const tree = value();
  ws();
  if (i < n) fail('Unexpected {found} after the end of the JSON value', i, { found: describe(text[i]) });
  return tree;
}

const indentUnit = indent => (indent === 'tabs' ? '\t' : ' '.repeat(+String(indent).split(':')[1] || 2));

export function printJsonTree(tree, { indent = 'spaces:2', minify = false, sortKeys = false } = {}) {
  const unit = indentUnit(indent);
  const rec = (node, depth) => {
    if (node.type === 'raw') return node.raw;
    const pad = unit.repeat(depth + 1), close = unit.repeat(depth);
    if (node.type === 'array') {
      if (!node.items.length) return '[]';
      const parts = node.items.map(v => rec(v, depth + 1));
      return minify ? `[${parts.join(',')}]` : `[\n${pad}${parts.join(`,\n${pad}`)}\n${close}]`;
    }
    if (!node.entries.length) return '{}';
    let entries = node.entries;
    if (sortKeys) entries = [...entries].sort((a, b) => (JSON.parse(a.key) < JSON.parse(b.key) ? -1 : JSON.parse(a.key) > JSON.parse(b.key) ? 1 : 0));
    const parts = entries.map(e => `${e.key}${minify ? ':' : ': '}${rec(e.value, depth + 1)}`);
    return minify ? `{${parts.join(',')}}` : `{\n${pad}${parts.join(`,\n${pad}`)}\n${close}}`;
  };
  return rec(tree, 0);
}

export function formatJson(text, opts = {}) { return printJsonTree(parseJsonTree(text), opts); }

/** XML validation with the browser's parser. Returns null or a FormatError. */
export function validateXml(text) {
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (!err) return null;
  const msg = err.textContent || '';
  const m = /line (\d+) at column (\d+):?\s*(.*)/i.exec(msg) || /(\d+):(\d+):?\s*(.*)/.exec(msg);
  const detail = (m?.[3] || msg).split('\n')[0].replace(/^error on line.*?:\s*/i, '').trim();
  return new FormatError(detail || 'The XML is not well-formed', m ? +m[1] : 1, m ? +m[2] : 1, null, null, !!detail);
}

function xmlTokens(text) {
  const toks = [];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^[>]|\[[\s\S]*?\])*>|<\/[^>]+>|<(?:"[^"]*"|'[^']*'|[^>"'])+>|[^<]+/gi;
  let m;
  while ((m = re.exec(text))) {
    const s = m[0];
    let type = 'text';
    if (s.startsWith('<!--')) type = 'comment';
    else if (s.startsWith('<![CDATA[')) type = 'cdata';
    else if (s.startsWith('<?')) type = 'pi';
    else if (/^<!DOCTYPE/i.test(s)) type = 'doctype';
    else if (s.startsWith('</')) type = 'close';
    else if (s.startsWith('<')) type = s.endsWith('/>') ? 'empty' : 'open';
    toks.push({ type, s });
  }
  return toks;
}

/** Pretty-print or minify XML. Elements with only text stay on one line. */
export function formatXml(text, { indent = 'spaces:2', minify = false } = {}) {
  const err = validateXml(text);
  if (err) throw err;
  const unit = indentUnit(indent);
  const toks = xmlTokens(text);
  if (minify) {
    return toks.filter(t => t.type !== 'text' || t.s.trim()).map(t => (t.type === 'text' ? t.s.replace(/\s+/g, ' ').trim() : t.type === 'open' || t.type === 'empty' ? t.s.replace(/\s+/g, ' ').replace(/\s+(\/?>)$/, '$1') : t.s)).join('');
  }
  let out = '', depth = 0;
  const line = s => { out += `${unit.repeat(depth)}${s}\n`; };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'text') { const s = t.s.trim(); if (s) line(s.replace(/\s*\n\s*/g, ' ')); continue; }
    if (t.type === 'open') {
      // <a>text</a> stays on one line
      const nx = toks[i + 1], nx2 = toks[i + 2];
      if (nx?.type === 'close') { line(t.s + nx.s); i++; continue; }
      if (nx?.type === 'text' && nx2?.type === 'close' && !nx.s.includes('\n')) { line(t.s + nx.s.trim() + nx2.s); i += 2; continue; }
      if (nx?.type === 'text' && nx2?.type === 'close') { line(t.s + nx.s.trim().replace(/\s*\n\s*/g, ' ') + nx2.s); i += 2; continue; }
      line(t.s); depth++; continue;
    }
    if (t.type === 'close') { depth = Math.max(0, depth - 1); line(t.s); continue; }
    line(t.s);
  }
  return out.trimEnd() + '\n';
}

function cssTokens(text) {
  const toks = [];
  const re = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|[^{};"'/]+|\//g;
  let m;
  while ((m = re.exec(text))) toks.push(m[0]);
  return toks;
}

/** Pretty-print or minify CSS (also SCSS/LESS nesting). */
export function formatCss(text, { indent = 'spaces:2', minify = false } = {}) {
  const unit = indentUnit(indent);
  // join tokens into statements split at { } ;
  const toks = cssTokens(text);
  const items = [];
  let buf = '';
  for (const tk of toks) {
    if (tk === '{' || tk === '}' || tk === ';') { items.push({ text: buf, end: tk }); buf = ''; }
    else if (tk.startsWith('/*')) { if (buf.trim()) buf += tk; else items.push({ comment: tk.trim(), pre: buf }); }
    else buf += tk;
  }
  if (buf.trim()) items.push({ text: buf, end: '' });
  const clean = s => s.replace(/\s+/g, ' ').trim();
  const cleanSel = s => clean(s).replace(/\s*,\s*/g, minify ? ',' : ', ').replace(/\s*([>+~])\s*/g, minify ? '$1' : ' $1 ');
  const cleanDecl = s => {
    const c = clean(s);
    const k = c.indexOf(':');
    if (k < 0) return c;
    const prop = c.slice(0, k).trim(), val = c.slice(k + 1).trim();
    return minify ? `${prop}:${val.replace(/\s*,\s*/g, ',').replace(/\s*!important/, '!important')}` : `${prop}: ${val.replace(/\s*,\s*/g, ', ')}`;
  };
  let out = '', depth = 0;
  if (minify) {
    for (const it of items) {
      if (it.comment) { if (it.comment.startsWith('/*!')) out += it.comment; continue; }
      if (it.end === '{') out += `${cleanSel(it.text)}{`;
      else if (it.end === '}') { const s = clean(it.text); if (s) out += cleanDecl(s); out = out.replace(/;$/, ''); out += '}'; }
      else if (it.end === ';') { const s = clean(it.text); if (s) out += `${/^@/.test(s) ? s : cleanDecl(s)};`; }
      else if (clean(it.text)) out += clean(it.text);
    }
    return out;
  }
  const line = s => { out += `${unit.repeat(depth)}${s}\n`; };
  for (const it of items) {
    if (it.comment) { line(it.comment); continue; }
    if (it.end === '{') {
      if (depth === 0 && out && !out.endsWith('{\n') && !out.endsWith('\n\n')) out += '\n';
      line(`${cleanSel(it.text)} {`); depth++;
    } else if (it.end === '}') {
      const s = clean(it.text); if (s) line(`${cleanDecl(s)};`);
      depth = Math.max(0, depth - 1); line('}');
    } else if (it.end === ';') {
      const s = clean(it.text);
      if (s) line(`${/^@/.test(s) ? s : cleanDecl(s)};`);
    } else if (clean(it.text)) line(clean(it.text));
  }
  return out.trimEnd() + '\n';
}

/** Validate YAML with js-yaml; returns null or a FormatError. */
export function validateYaml(yamlLib, text) {
  try { yamlLib.loadAll(text, () => {}); return null; }
  catch (err) {
    const m = err.mark;
    return new FormatError((err.reason || err.message || 'Invalid YAML').split('\n')[0], m ? m.line + 1 : 1, m ? m.column + 1 : 1, null, null, true);
  }
}

export function yamlToJson(yamlLib, text, indent = 'spaces:2') {
  const err = validateYaml(yamlLib, text);
  if (err) throw err;
  const docs = [];
  yamlLib.loadAll(text, d => docs.push(d));
  const data = docs.length === 1 ? docs[0] : docs;
  return JSON.stringify(data, null, indentUnit(indent)) + '\n';
}

export function jsonToYaml(yamlLib, text) {
  parseJsonTree(text);
  return yamlLib.dump(JSON.parse(text), { lineWidth: -1, noRefs: true });
}

/** Validate a document in its own language. Returns null (valid), a FormatError, or undefined (no validator). */
export async function validate(lang, text, yamlLib) {
  if (lang === 'json') { try { parseJsonTree(text); return null; } catch (e) { return e; } }
  if (lang === 'xml') return validateXml(text);
  if (lang === 'yaml' && yamlLib) return validateYaml(yamlLib, text);
  return undefined;
}

// ─── Line and case transforms ─────────────────────────────────────────────────

const wordsOf = s => s
  .replace(/([a-z\d])([A-Z])/g, '$1 $2')
  .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const mapLines = (s, fn) => s.split('\n').map(line => {
  const m = /^(\s*)(.*?)(\s*)$/.exec(line);
  return m[2] ? m[1] + fn(m[2]) + m[3] : line;
});

export const CASES = {
  upper: s => s.toLocaleUpperCase(),
  lower: s => s.toLocaleLowerCase(),
  title: s => s.toLocaleLowerCase().replace(/(^|[\s\-–—("'“‘/])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase()),
  sentence: s => s.toLocaleLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase()),
  camel: s => mapLines(s, x => wordsOf(x).map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('')).join('\n'),
  pascal: s => mapLines(s, x => wordsOf(x).map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('')).join('\n'),
  snake: s => mapLines(s, x => wordsOf(x).map(w => w.toLowerCase()).join('_')).join('\n'),
  kebab: s => mapLines(s, x => wordsOf(x).map(w => w.toLowerCase()).join('-')).join('\n'),
  constant: s => mapLines(s, x => wordsOf(x).map(w => w.toUpperCase()).join('_')).join('\n'),
  invert: s => [...s].map(c => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''),
};

const collator = (caseSensitive) => new Intl.Collator(undefined, { numeric: false, sensitivity: caseSensitive ? 'variant' : 'accent' });
const leadingNumber = s => {
  const m = /^\s*[$€£¥]?\s*([-+]?(?:\d[\d,' ]*(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?)/i.exec(s);
  return m ? parseFloat(m[1].replace(/[,' ]/g, '')) : NaN;
};

/**
 * Sort lines. order: az | za | num | numdesc | natural | length | reverse | shuffle
 */
export function sortLines(lines, { order = 'az', caseSensitive = false, unique = false, removeBlank = false, trim = false } = {}) {
  let out = lines.map(l => (trim ? l.trim() : l));
  if (removeBlank) out = out.filter(l => l.trim());
  if (unique) out = dedupeLines(out, { caseSensitive, trimCompare: !trim ? false : true });
  const col = collator(caseSensitive);
  const nat = new Intl.Collator(undefined, { numeric: true, sensitivity: caseSensitive ? 'variant' : 'accent' });
  const cmpText = (a, b) => col.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
  const byNum = dir => (a, b) => {
    const x = leadingNumber(a), y = leadingNumber(b);
    if (isNaN(x) && isNaN(y)) return cmpText(a, b);
    if (isNaN(x)) return 1;
    if (isNaN(y)) return -1;
    return (x - y) * dir || cmpText(a, b);
  };
  const idx = out.map((l, i) => [l, i]);
  const stable = cmp => idx.sort((p, q) => cmp(p[0], q[0]) || p[1] - q[1]).map(p => p[0]);
  switch (order) {
    case 'az': return stable(cmpText);
    case 'za': return stable((a, b) => -cmpText(a, b));
    case 'num': return stable(byNum(1));
    case 'numdesc': return stable(byNum(-1));
    case 'natural': return stable((a, b) => nat.compare(a, b));
    case 'length': return stable((a, b) => a.length - b.length);
    case 'reverse': return [...out].reverse();
    case 'shuffle': { const a = [...out]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
    default: return out;
  }
}

/** Keep the first occurrence of each line. */
export function dedupeLines(lines, { caseSensitive = true, trimCompare = false, keepBlank = true } = {}) {
  const seen = new Set();
  return lines.filter(l => {
    if (keepBlank && !l.trim()) return true;
    let k = trimCompare ? l.trim() : l;
    if (!caseSensitive) k = k.toLocaleLowerCase();
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
}

export const LINE_OPS = {
  removeBlank: lines => lines.filter(l => l.trim()),
  collapseBlank: lines => lines.filter((l, i) => l.trim() || (i > 0 && lines[i - 1].trim())),
  trim: lines => lines.map(l => l.trim()),
  trimEnd: lines => lines.map(l => l.replace(/\s+$/, '')),
  trimStart: lines => lines.map(l => l.replace(/^\s+/, '')),
  reverse: lines => [...lines].reverse(),
  number: lines => { const w = String(lines.length).length; return lines.map((l, i) => `${String(i + 1).padStart(w, ' ')}. ${l}`); },
  join: lines => [lines.map(l => l.trim()).filter(Boolean).join(' ')],
  tabsToSpaces: (lines, n = 4) => lines.map(l => { let col = 0, o = ''; for (const c of l) { if (c === '\t') { const k = n - (col % n); o += ' '.repeat(k); col += k; } else { o += c; col++; } } return o; }),
  spacesToTabs: (lines, n = 4) => lines.map(l => { const m = /^ +/.exec(l); if (!m) return l; const tabs = Math.floor(m[0].length / n); return '\t'.repeat(tabs) + ' '.repeat(m[0].length % n) + l.slice(m[0].length); }),
};

export function prefixSuffix(lines, prefix = '', suffix = '', { skipBlank = true } = {}) {
  return lines.map((l, i) => (skipBlank && !l.trim() ? l : prefix.replaceAll('{n}', i + 1) + l + suffix.replaceAll('{n}', i + 1)));
}

/** Count matches of a regex for the preview, with a safety cap. */
export function buildRegex(query, { regex = false, caseSensitive = false, wholeWord = false, multiline = true, dotAll = false } = {}) {
  if (!query) return null;
  let src = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  const flags = `g${caseSensitive ? '' : 'i'}${multiline ? 'm' : ''}${dotAll ? 's' : ''}u`;
  return new RegExp(src, flags);
}

export function findAll(text, re, max = 100000) {
  const out = [];
  if (!re) return out;
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text)) && out.length < max) {
    out.push({ from: m.index, to: m.index + m[0].length, groups: m });
    if (m[0].length === 0) re.lastIndex = m.index + (text.codePointAt(m.index) > 0xffff ? 2 : 1);
  }
  return out;
}

/** The replacement for one match: $1, $<name>, $&, \n and \t are honoured in regex mode. */
export function expandReplacement(m, replacement, regex) {
  if (!regex) return replacement;
  const rep = replacement.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\');
  return rep.replace(/\$(\$|&|`|'|\d{1,2}|<([^>]+)>)/g, (all, k, name) => {
    if (k === '$') return '$';
    if (k === '&') return m[0];
    if (name !== undefined) return m.groups?.[name] ?? '';
    if (/^\d+$/.test(k)) { const n = +k; if (n > 0 && n < m.length) return m[n] ?? ''; if (k.length === 2 && +k[0] < m.length) return (m[+k[0]] ?? '') + k[1]; return all; }
    return all;
  });
}

export function replaceAll(text, re, replacement, regex) {
  const matches = findAll(text, re);
  if (!matches.length) return { text, count: 0 };
  let out = '', last = 0;
  for (const m of matches) { out += text.slice(last, m.from) + expandReplacement(m.groups, replacement, regex); last = m.to; }
  return { text: out + text.slice(last), count: matches.length };
}

// ─── Encoders and hashes ──────────────────────────────────────────────────────

export function base64Encode(text, { url = false } = {}) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b = btoa(bin);
  return url ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b;
}

export function base64DecodeBytes(text) {
  let s = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('This is not valid Base64');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function base64Decode(text) {
  const bytes = base64DecodeBytes(text);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('The decoded data is binary, not UTF-8 text'); }
}

export const urlEncode = (s, { component = true } = {}) => (component ? encodeURIComponent(s) : encodeURI(s));
export function urlDecode(s) {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { throw new Error('This text contains an invalid % escape'); }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', deg: '°', plusmn: '±', times: '×', divide: '÷', laquo: '«', raquo: '»', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç' };

export function htmlEncode(s, { nonAscii = false } = {}) {
  let out = s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  if (nonAscii) out = out.replace(/[^\x00-\x7f]/gu, c => `&#x${c.codePointAt(0).toString(16).toUpperCase()};`);
  return out;
}

export function htmlDecode(s) {
  return s.replace(/&(#\d+|#x[\da-fA-F]+|[A-Za-z][\w]*);/g, (all, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return all; } }
    if (NAMED[e] !== undefined) return NAMED[e];
    if (typeof document !== 'undefined') { const ta = document.createElement('textarea'); ta.innerHTML = all; return ta.value; }
    return all;
  });
}

/** Decode a JSON Web Token without verifying it. */
export function decodeJwt(token) {
  const parts = token.trim().split('.');
  if (parts.length < 2 || parts.length > 3) throw new Error('A JWT has three parts separated by dots');
  const dec = p => { try { return JSON.parse(base64Decode(p)); } catch { throw new Error('The token parts are not valid Base64URL-encoded JSON'); } };
  const header = dec(parts[0]), payload = dec(parts[1]);
  const times = {};
  for (const k of ['iat', 'nbf', 'exp']) if (typeof payload[k] === 'number') times[k] = new Date(payload[k] * 1000);
  return { header, payload, signature: parts[2] || '', times, expired: times.exp ? times.exp.getTime() < Date.now() : null };
}

export function md5(text) {
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
  const len = bytes.length;
  const total = ((len + 8) >>> 6) + 1 << 6;
  const buf = new Uint8Array(total);
  buf.set(bytes); buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (len * 8) >>> 0, true);
  dv.setUint32(total - 4, Math.floor(len / 0x20000000), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < total; off += 64) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + dv.getUint32(off + g * 4, true)) >>> 0;
      A = D; D = C; C = B;
      const s = S[(i >> 4) * 4 + (i & 3)];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => out.setUint32(i * 4, v, true));
  return [...new Uint8Array(out.buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-1/256/384/512 (Web Crypto) or MD5, of the UTF-8 bytes of the text, as hex. */
export async function hash(text, algo = 'SHA-256') {
  if (algo === 'MD5') return md5(text);
  if (!globalThis.crypto?.subtle) throw new Error('Hashing needs a secure context (https or localhost)');
  const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ─── Statistics ───────────────────────────────────────────────────────────────

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;

export function countWords(text) {
  if (text.length > 2e6 || !segmenter) return (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
  let n = 0;
  for (const s of segmenter.segment(text)) if (s.isWordLike) n++;
  return n;
}

export function textStats(text) {
  const lines = text === '' ? 1 : text.split('\n').length;
  const words = countWords(text);
  const chars = [...text].length - (text.match(/\n/g) || []).length;
  const noSpaces = (text.match(/[^\s]/gu) || []).length;
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim()).length;
  const sentences = (text.match(/[^.!?…\s][^.!?…]*(?:[.!?…]+|$)/gu) || []).filter(s => /\p{L}/u.test(s)).length;
  const blank = text.split('\n').filter(l => !l.trim()).length;
  return { lines, words, chars, noSpaces, paragraphs, sentences, blank, readingMin: words / 230, speakingMin: words / 130 };
}

export function fmtDuration(min) {
  if (min < 1) { const s = Math.max(0, Math.round(min * 60)); return `${s} s`; }
  if (min < 60) return `${Math.round(min)} min`;
  return `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`;
}

// ─── Outline ──────────────────────────────────────────────────────────────────

/** Headings, keys or symbols of a document: [{level, text, line, kind}]. */
export function outline(lang, text, { max = 2000 } = {}) {
  const lines = text.split('\n');
  const out = [];
  const add = (level, label, line, kind) => { if (out.length < max) out.push({ level, text: label.trim().slice(0, 120), line, kind }); };
  if (lang === 'markdown') {
    let fence = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const f = /^\s*(`{3,}|~{3,})/.exec(l);
      if (f) { if (!fence) fence = f[1][0]; else if (l.trim()[0] === fence) fence = null; continue; }
      if (fence) continue;
      const m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
      if (m) add(m[1].length, m[2].replace(/[*_`]/g, ''), i, 'heading');
      else if (i > 0 && /^\s{0,3}(=+|-{2,})\s*$/.test(l) && lines[i - 1].trim() && !/^\s*[-*+]\s/.test(lines[i - 1])) add(l.trim()[0] === '=' ? 1 : 2, lines[i - 1], i - 1, 'heading');
    }
    return out;
  }
  if (lang === 'json') {
    try {
      const tree = parseJsonTree(text);
      const walk = (node, level) => {
        if (level > 2) return;
        if (node.type === 'object') for (const e of node.entries) {
          const lc = lineColAt(text, e.at);
          const kind = e.value.type === 'object' ? 'object' : e.value.type === 'array' ? 'array' : 'key';
          add(level, JSON.parse(e.key) + (e.value.type === 'array' ? ` [${e.value.items.length}]` : ''), lc.line - 1, kind);
          walk(e.value, level + 1);
        }
      };
      walk(tree, 1);
    } catch { /* invalid JSON: no outline */ }
    return out;
  }
  if (lang === 'yaml') {
    lines.forEach((l, i) => { const m = /^( {0,4})([\w"'][^:#]*?):(\s|$)/.exec(l); if (m && !l.trim().startsWith('#')) add(m[1].length ? 2 : 1, m[2].replace(/^["']|["']$/g, ''), i, 'key'); });
    return out;
  }
  if (lang === 'ini') { lines.forEach((l, i) => { const m = /^\s*\[\[?([^\]]+)\]/.exec(l); if (m) add(1, m[1], i, 'section'); }); return out; }
  if (lang === 'css') {
    lines.forEach((l, i) => { const m = /^(\s*)([^{}/;][^{};]*?)\s*\{/.exec(l); if (m) add(m[1].length ? 2 : 1, m[2], i, m[2][0] === '@' ? 'at' : 'rule'); });
    return out;
  }
  if (lang === 'html' || lang === 'xml') {
    lines.forEach((l, i) => {
      const h = /<h([1-6])[^>]*>(.*?)(<\/h\1>|$)/i.exec(l);
      if (lang === 'html' && h) { add(+h[1], h[2].replace(/<[^>]+>/g, ''), i, 'heading'); return; }
      const id = /<([\w:-]+)[^>]*\bid=["']([^"']+)["']/.exec(l);
      if (id) add(lang === 'html' ? 6 : 1, `${id[1]}#${id[2]}`, i, 'element');
      else if (lang === 'xml') { const m = /^( {0,4}|\t?)<([\w:-]+)[\s>]/.exec(l); if (m) add(m[1].length ? 2 : 1, `<${m[2]}>`, i, 'element'); }
    });
    return out;
  }
  if (lang === 'sql') {
    lines.forEach((l, i) => { const m = /^\s*(create|alter|drop)\s+(or\s+replace\s+)?(temporary\s+)?(table|view|index|function|procedure|trigger|schema|database)\s+(if\s+(not\s+)?exists\s+)?([\w."`[\]]+)/i.exec(l); if (m) add(1, `${m[4].toUpperCase()} ${m[7]}`, i, 'object'); });
    return out;
  }
  const patterns = {
    javascript: [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)/, /^\s*(?:export\s+)?(?:default\s+)?class\s+([\w$]+)/, /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/, /^\s{2,4}(?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?(?!if\b|for\b|while\b|switch\b|catch\b|return\b)([\w$]+)\s*\([^)]*\)\s*\{/],
    python: [/^\s*(?:async\s+)?def\s+(\w+)/, /^\s*class\s+(\w+)/],
    shell: [/^\s*(?:function\s+)?([\w-]+)\s*\(\)\s*\{?/, /^\s*function\s+([\w-]+)/],
    go: [/^func\s+(?:\([^)]*\)\s*)?(\w+)/, /^type\s+(\w+)/],
    rust: [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/, /^\s*(?:pub\s+)?(?:struct|enum|trait|impl|mod)\s+([\w<>]+)/],
    php: [/^\s*(?:public|private|protected|static|\s)*function\s+(\w+)/, /^\s*(?:abstract\s+|final\s+)?class\s+(\w+)/],
    ruby: [/^\s*def\s+([\w.?!]+)/, /^\s*(?:class|module)\s+([\w:]+)/],
    c: [/^(?!\s*(?:if|for|while|switch|return)\b)[\w\s*]+?\b(\w+)\s*\([^;]*\)\s*\{?\s*$/, /^\s*(?:typedef\s+)?struct\s+(\w+)/],
    lua: [/^\s*(?:local\s+)?function\s+([\w.:]+)/],
    r: [/^\s*([\w.]+)\s*(?:<-|=)\s*function/],
    dockerfile: [/^\s*FROM\s+(\S+)/i],
  };
  patterns.typescript = [...patterns.javascript, /^\s*(?:export\s+)?(?:interface|type|enum)\s+([\w$]+)/];
  patterns.cpp = [...patterns.c, /^\s*(?:class|namespace)\s+(\w+)/];
  patterns.java = patterns.csharp = patterns.kotlin = patterns.swift = [/^\s*(?:(?:public|private|protected|internal|static|final|abstract|sealed|open|override|data|async|virtual)\s+)*(?:class|interface|enum|record|struct|object|protocol|extension)\s+(\w+)/, /^\s*(?:(?:public|private|protected|internal|static|final|abstract|override|async|virtual|suspend|open)\s+)*(?:fun\s+|func\s+)?[\w<>[\],.?]*\s*\b(\w+)\s*\([^;]*\)\s*(?:throws\s+[\w, ]+)?\s*[{:=]?\s*$/];
  const pats = patterns[lang];
  if (!pats) return out;
  const kinds = ['function', 'class', 'function', 'method'];
  for (let i = 0; i < lines.length && out.length < max; i++) {
    for (let k = 0; k < pats.length; k++) {
      const m = pats[k].exec(lines[i]);
      if (m && m[1] && !/^(if|for|while|switch|return|else|catch|new)$/.test(m[1])) { add(/^\s/.test(lines[i]) ? 2 : 1, m[1], i, /class|struct|interface|type|enum|impl|mod|module|record|object|namespace|protocol/.test(lines[i].slice(0, m.index + lines[i].indexOf(m[1]))) ? 'class' : kinds[k] || 'function'); break; }
    }
  }
  return out;
}

// ─── Markdown export ──────────────────────────────────────────────────────────

export const MARKDOWN_CSS = `
:root { color-scheme: light dark; }
body { font: 16px/1.6 -apple-system, "Segoe UI", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif; max-width: 760px; margin: 0 auto; padding: 32px 24px 64px; color: #1f2328; background: #fff; overflow-wrap: break-word; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.6em 0 .6em; font-weight: 650; }
h1 { font-size: 2em; border-bottom: 1px solid #d8dee4; padding-bottom: .3em; margin-top: .2em; }
h2 { font-size: 1.5em; border-bottom: 1px solid #d8dee4; padding-bottom: .3em; }
h3 { font-size: 1.25em; }
a { color: #0969da; text-decoration: none; } a:hover { text-decoration: underline; }
code, pre { font: 0.875em/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
code { background: rgba(127,127,127,.14); padding: .15em .35em; border-radius: 5px; }
pre { background: #f6f8fa; padding: 14px 16px; border-radius: 8px; overflow: auto; }
pre code { background: none; padding: 0; font-size: 1em; }
blockquote { margin: 0 0 1em; padding: 0 1em; color: #59636e; border-left: .25em solid #d1d9e0; }
table { border-collapse: collapse; margin: 0 0 1em; display: block; overflow: auto; }
th, td { border: 1px solid #d1d9e0; padding: 6px 13px; }
th { background: #f6f8fa; font-weight: 600; }
img { max-width: 100%; }
hr { border: 0; border-top: 1px solid #d1d9e0; margin: 1.6em 0; }
ul, ol { padding-left: 2em; }
li + li { margin-top: .25em; }
input[type=checkbox] { margin-right: .4em; }
@media (prefers-color-scheme: dark) {
  body { color: #e6edf3; background: #0d1117; }
  h1, h2 { border-color: #30363d; } a { color: #4493f8; }
  pre, th { background: #161b22; } th, td { border-color: #30363d; }
  blockquote { color: #9198a1; border-color: #3d444d; } hr { border-color: #30363d; }
}
@media print { body { max-width: none; padding: 0; } pre { white-space: pre-wrap; } }
`;

export function markdownTitle(text, fallback = 'Document') {
  const m = /^\s{0,3}#\s+(.+?)\s*#*\s*$/m.exec(text);
  return m ? m[1].replace(/[*_`]/g, '') : fallback;
}

export function markdownHtmlDocument(bodyHtml, title) {
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>${MARKDOWN_CSS}</style>\n</head>\n<body>\n${bodyHtml}\n</body>\n</html>\n`;
}

/** Give headings ids (like GitHub) so links to #sections work. */
export function slugify(s, used = new Map()) {
  let base = s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
  const n = used.get(base) || 0;
  used.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}
