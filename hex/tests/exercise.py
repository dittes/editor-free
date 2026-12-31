"""Open every menu, submenu, tool, dialog and panel. Used by the language test."""


def esc(P):
    P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(60)


def close_dialogs(P):
    for _ in range(3):
        if P.js("() => !!document.querySelector('.backdrop.show .dialog')"):
            P.js("() => document.querySelector('.backdrop.show .dlg-x').click()"); P.pg.wait_for_timeout(180)


def menus(P, mobile=False):
    pg = P.pg
    if mobile:
        pg.click('#menuBtn'); pg.wait_for_timeout(100)
        n = P.js("() => document.querySelectorAll('.menu .menu-item').length")
        for i in range(n):
            pg.locator('.menu .menu-item').nth(i).click(); pg.wait_for_timeout(80)
            subs = P.js("() => [...document.querySelectorAll('.menu .menu-item')].map((e, i) => e.querySelector('.mi-key svg') && !e.classList.contains('disabled') ? i : -1).filter(i => i > 0)")
            for j in subs:
                pg.locator('.menu .menu-item').nth(j).click(); pg.wait_for_timeout(60)
                pg.locator('.menu .menu-item.menu-back').click(); pg.wait_for_timeout(60)
            pg.locator('.menu .menu-item.menu-back').click(); pg.wait_for_timeout(60)
        esc(P)
        return
    for i in range(P.js("() => document.querySelectorAll('.menubar-item').length")):
        btn = pg.locator('.menubar-item').nth(i)
        btn.dispatch_event('pointerdown'); pg.wait_for_timeout(80)
        subs = P.js("() => [...document.querySelectorAll('body > .menu > .menu-item')].map((e, i) => e.querySelector('.mi-key svg') && !e.classList.contains('disabled') ? i : -1).filter(i => i >= 0)")
        for j in subs:
            pg.locator('body > .menu > .menu-item').nth(j).hover(); pg.wait_for_timeout(60)
        esc(P)


def exercise(P, mobile=False):
    pg = P.pg
    P.js("() => document.querySelector('#start') && null")
    P.open(['a.bin', 'b.bin', 'img.png', 'arch.zip'])
    P.js("() => hexStudio.app.viewer && null")
    menus(P, mobile)
    # Toolbar dropdowns
    for tid in ('bpr', 'enc', 'tools'):
        if P.js(f"() => getComputedStyle(document.querySelector('.tb-btn[data-id={tid}]')).display !== 'none'"):
            pg.click(f'.tb-btn[data-id={tid}]'); pg.wait_for_timeout(60); esc(P)
    # Context menu
    P.js("() => hexStudio.viewer.reveal(16, 40)")
    P.js("() => { const g = hexStudio.viewer.focusGrid; const r = g.rows[1].b[2].getBoundingClientRect(); g.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 3, clientY: r.top + 3 })); }")
    pg.wait_for_timeout(80); esc(P)
    P.js("() => { hexStudio.tools.stringsDialog(); }"); pg.wait_for_timeout(400); esc(P)
    # Sidebar panels
    for tab in ('structure', 'search', 'checksums'):
        P.js(f"() => hexStudio.sidebar.show('{tab}')"); pg.wait_for_timeout(120)
    P.js("() => hexStudio.sidebar.focusSearch('zzzzqqq')")
    for kind in ('hex', 'utf-8', 'ascii', 'utf-16le', 'utf-16be'):
        P.js(f"() => {{ const s = document.querySelector('.search-view select'); s.value = '{kind}'; s.dispatchEvent(new Event('change')); }}")
    P.js("() => hexStudio.sidebar.findAll(true)"); pg.wait_for_timeout(300)
    P.js("() => { const s = document.querySelector('.search-view select'); s.value = 'hex'; s.dispatchEvent(new Event('change')); }")
    P.js("() => { hexStudio.sidebar.q.value = 'zz'; hexStudio.sidebar.findAll(true); }"); pg.wait_for_timeout(100)
    P.js("() => { hexStudio.sidebar.q.value = '48 65'; hexStudio.sidebar.findAll(true); }"); pg.wait_for_timeout(400)
    P.js("() => hexStudio.sidebar.step(1)"); pg.wait_for_timeout(100)
    P.js("() => { hexStudio.sidebar.r.value = '??'; return hexStudio.sidebar.replaceOne(); }"); pg.wait_for_timeout(200)
    P.js("() => { hexStudio.sidebar.r.value = '41'; return hexStudio.sidebar.replaceAll(); }"); pg.wait_for_timeout(500)
    P.js("() => hexStudio.sidebar.computeHashes('selection')"); pg.wait_for_timeout(500)
    P.js("() => hexStudio.sidebar.computeHashes('file')"); pg.wait_for_timeout(500)
    P.js("() => hexStudio.sidebar.addBookmark()"); pg.wait_for_timeout(100)
    P.js("() => hexStudio.sidebar.show('structure')"); pg.wait_for_timeout(200)
    P.js("() => { const b = document.querySelector('.bm-more'); b && b.click(); }"); pg.wait_for_timeout(80)
    P.js("() => { const it = [...document.querySelectorAll('.menu .menu-item')].find(e => e.querySelector('.mi-key svg')); it && it.dispatchEvent(new PointerEvent('pointerenter')); }"); pg.wait_for_timeout(60)
    esc(P)
    # Inspector: invalid value, endian toggle, edits
    P.js("() => { const i = document.querySelector('.di-val[data-key=\"i8\"]'); i.value = 'nope'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }")
    P.js("() => document.querySelectorAll('.inspector .segmented button')[1].click()")
    P.js("() => document.querySelectorAll('.inspector .segmented button')[0].click()")
    P.js("() => { const i = document.querySelector('.di-val[data-key=\"u8\"]'); i.value = '65'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }")
    # Status messages
    P.js("() => { hexStudio.actions.toggleMode(); hexStudio.actions.toggleMode(); hexStudio.actions.undo(); hexStudio.actions.redo(); }")
    P.js("() => hexStudio.viewer.typeText('xyz')")  # invalid hex digits message
    # Dialogs
    tools = [
        "hexStudio.tools.newFileDialog()", "hexStudio.tools.gotoDialog()", "hexStudio.tools.compareDialog()",
        "hexStudio.tools.snippetDialog()", "hexStudio.tools.bitwiseDialog()", "hexStudio.tools.fillDialog()",
        "hexStudio.tools.exportRecordsDialog('ihex')", "hexStudio.tools.importTextDialog()",
    ]
    for code in tools:
        P.js(f"() => {{ {code}; }}"); pg.wait_for_timeout(250)
        # flip through segmented controls and selects inside the dialog
        P.js("""() => { const d = document.querySelector('.backdrop.show .dialog'); if (!d) return;
          d.querySelectorAll('.segmented button:not(:disabled)').forEach(b => b.click());
          d.querySelectorAll('select').forEach(s => { for (const o of s.options) { s.value = o.value; s.dispatchEvent(new Event('change')); } }); }""")
        pg.wait_for_timeout(150)
        P.js("() => { const d = document.querySelector('.backdrop.show .dialog'); const p = d && d.querySelector('.btn.primary'); p && p.click(); }")
        pg.wait_for_timeout(200)
        close_dialogs(P)
    P.js("() => { hexStudio.tools.statsDialog(); }"); pg.wait_for_timeout(900); close_dialogs(P)
    P.js("() => { const k = new KeyboardEvent('keydown', { key: '?', bubbles: true }); document.body.dispatchEvent(k); }"); pg.wait_for_timeout(200); close_dialogs(P)
    P.js("() => { [...document.querySelectorAll('.menubar-item')].length; }")
    P.js("() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F4' }))")
    P.js("() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F4' }))")
    # About dialog via Help menu items
    P.js("() => { hexStudio.actions && 0; }")
    # Compare mode and the differences panel
    P.js("() => { const s = hexStudio.state.docs; return hexStudio.actions.startCompare(s.find(d => d.name === 'a.bin'), s.find(d => d.name === 'b.bin')); }")
    pg.wait_for_timeout(900)
    P.js("() => { hexStudio.actions.nextDiff(1); hexStudio.actions.nextDiff(-1); }")
    menus(P, mobile)
    P.js("() => hexStudio.actions.endCompare()"); pg.wait_for_timeout(200)
    # Import an invalid Intel HEX file → error toast
    P.js("() => hexStudio.tools.importRecordsDialog(new File([':10zz\\n'], 'bad.hex'))"); pg.wait_for_timeout(200)
    P.js("() => hexStudio.tools.importRecordsDialog(new File(['S1zz\\n'], 'bad.srec'))"); pg.wait_for_timeout(200)
    P.js("() => hexStudio.tools.importRecordsDialog(new File([':0400000001020304F2\\n'], 'c.hex'))"); pg.wait_for_timeout(200)
    # Unsaved-changes prompt
    P.js("() => { const d = hexStudio.viewer.doc; hexStudio.viewer.typeText('ff'); }")
    P.js("() => document.querySelector('.tab.on .tab-close').click()"); pg.wait_for_timeout(250)
    close_dialogs(P)
    # About and shortcuts through the Help menu
    for label_idx in (0, 1):
        P.js(f"() => {{ const items = [...document.querySelectorAll('.menubar-item')]; items[items.length - 1].dispatchEvent(new PointerEvent('pointerdown')); }}")
        pg.wait_for_timeout(80)
        P.js(f"() => document.querySelectorAll('body > .menu > .menu-item')[{label_idx}].click()")
        pg.wait_for_timeout(200); close_dialogs(P)
    # Close every doc to show the start screen (with recent files)
    P.js("() => { for (const d of [...hexStudio.state.docs]) { d.dirty = false; } }")
    P.js("async () => { for (const d of [...hexStudio.state.docs]) await hexStudio.app.viewer && null; }")
    for _ in range(8):
        if not P.js("() => !!document.querySelector('.tab .tab-close')"): break
        P.js("() => { for (const d of hexStudio.state.docs) d.dirty = false; document.querySelector('.tab .tab-close').click(); }"); pg.wait_for_timeout(120)
    pg.wait_for_timeout(500)
