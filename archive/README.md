# Archive Studio

Open, edit and create ZIP archives in the browser. Route `/archive/`, app-id `archivestudio`, storage prefix `archivestudio.`. Plain ES modules, no build step; the shell comes from `/shared/`.

## What it does

- Opens ZIP (ZIP64, self-extracting, damaged directory), TAR, TAR.GZ, GZ and ZIP-based files (EPUB, DOCX, JAR, CBZ and more). RAR, 7z and other formats get a clear message.
- Add, rename, move, replace, delete, edit text, archives inside archives, copy and paste between archives, undo.
- Reads AES-128/192/256 and ZipCrypto, writes AES-256 (AE-2) and ZipCrypto.
- Extract into a folder (Chrome, Edge) or as downloads (Firefox, Safari).
- Check for damaged files, unsafe paths and hidden system files; split into several ZIPs; save as ZIP, TAR or TAR.GZ.

## Code

| File | Job |
| --- | --- |
| `js/zip.js`, `tar.js`, `codepages.js` | Read and write the containers. Nothing is unpacked while opening |
| `js/crypto.js` | CRC-32, AES (WinZip layout), PBKDF2 and ZipCrypto. Written here because WebCrypto has no little-endian counter |
| `js/codec-worker.js`, `codec.js` | Inflate, deflate, encryption and checksums in a pool of workers |
| `js/doc.js` | `ArchiveDoc`: frozen entries, undo by snapshots, folder tree. `Content` is a slice of the source file or a new file |
| `js/ops.js` | Open, pack, merge, extract, safe paths, checks, splitting, lists |
| `js/viewer.js`, `sidebar.js`, `inspector.js`, `preview.js` | The interface; the list only creates visible rows |
| `js/tools.js` | Dialogs and long jobs |

Things to know when changing it:

- Untouched files are copied as compressed bytes. Only a new password or an explicit compression level repacks them.
- An opened archive stays on disk and is read in slices. Before the file is overwritten, `release()` in `app.js` copies out what undo or another tab still needs.
- An EPUB must start with an uncompressed `mimetype` entry; `pack()` keeps it that way.
- Extracting never leaves the chosen folder: `safePath()` drops `..` and drive letters and adjusts names Windows refuses.
- File contents are untrusted: HTML and SVG are shown as text or through `<img>` only.

## Tests

```
python3 -m http.server 8140                              # in the repo root
python3 -I archive/tests/fixtures.py /tmp/arc/in         # needs pyzipper, Pillow and zip
node archive/tests/run.mjs                               # SECTIONS=open,edit,save,password,extract,check,add,big,phone
python3 -I archive/tests/verify.py /tmp/arc              # Python, Info-ZIP and GNU tar check the saved archives
node archive/tests/i18n.mjs                              # no missing translations, no text that does not fit
```

Translations live in `tests/i18n_src.py`; run it to regenerate `js/i18n-*.js`.

Vendored: fflate.
