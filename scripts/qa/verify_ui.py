"""Exercise the built React renderer through local-only synthetic IPC.

No app code is replaced. These are Chromium integration tests, not a WebView2
benchmark. See README.md for the independent Rust and Windows checks.
"""
import argparse
import base64
import contextlib
import functools
import hashlib
import http.server
import json
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
PALETTES = {
    "Mint": "#10b981", "Iris": "#6366f1", "Steel": "#3b82f6",
    "Rose": "#f43f5e", "Copper": "#f59e0b", "Graphite": "#94a3b8",
}
MAIN = (1180, 760)
WIDE = (1360, 840)
LAUNCHER = (780, 520)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@contextlib.contextmanager
def serve(dist):
    handler = functools.partial(Quiet, directory=str(dist))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


def button(p, label):
    return p.get_by_role("button", name=label, exact=True)


def nav(p, name):
    return p.get_by_role("navigation").get_by_role(
        "button", name=re.compile(r"^" + re.escape(name) + r"(?:\s*[0-9,]+)?$")
    )


def radio(p, name):
    return p.get_by_role("radio", name=name, exact=True)


def calls(p, cmd):
    return p.evaluate("cmd => __qa.calls.filter(c=>c.cmd===cmd).map(c=>c.args)", cmd)


def invoked(p, cmd, count=1):
    p.wait_for_function(
        "([cmd,n]) => __qa.calls.filter(c=>c.cmd===cmd).length>=n", arg=[cmd, count]
    )
    return calls(p, cmd)[-1]


def query(p, **fields):
    p.wait_for_function("""fields => {
      const q = __qa.calls.filter(c => c.cmd==='list_items').at(-1)?.args.query;
      return q && Object.keys(fields).every(k => JSON.stringify(q[k]) === JSON.stringify(fields[k]));
    }""", arg=fields)


def emit(p, event, value=None):
    p.evaluate("([event,value]) => __qa.emit(event,value)", [event, value])


def settle(p, duration=280):
    # Used for visual sampling and explicit debounce checks, not instead of
    # waiting for the expected query/element.
    p.evaluate("document.fonts.ready")
    p.wait_for_timeout(duration)


def geometry(p):
    failures = p.evaluate("""() => {
      const out = [], d = document.documentElement;
      if (d.scrollWidth > innerWidth + 1 || d.scrollHeight > innerHeight + 1)
        out.push('root: '+d.scrollWidth+'x'+d.scrollHeight);
      const surfaces = '.nx-library,.nx-inspector,.nx-sidebar,.nx-settings,.nx-settings-scroll,[role=dialog],[role=menu]';
      for (const el of document.querySelectorAll(surfaces)) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
           out.push(el.className+' out of bounds '+JSON.stringify(r));
        if (el.scrollWidth > el.clientWidth + 2)
          out.push(el.className+' internal horizontal overflow '+(el.scrollWidth-el.clientWidth));
      }
      return out;
    }""")
    assert not failures, failures


def shot(p, out, name):
    settle(p)
    geometry(p)
    p.mouse.move(1, 1)
    p.screenshot(path=out / "screens" / (name + ".png"))


def open_history(p, url, size=MAIN, suffix=""):
    p.set_viewport_size(dict(zip(("width", "height"), size)))
    p.goto(url + suffix)
    expect(p.locator("#nexus-search")).to_be_visible()
    invoked(p, "list_items")
    if "rows=0" not in suffix:
        expect(p.get_by_role("option").first).to_be_visible()
        invoked(p, "get_item")
    settle(p, 100)


def open_launcher(p, url, size=LAUNCHER, suffix=''):
    p.set_viewport_size(dict(zip(("width", "height"), size)))
    p.goto(url + "?view=launcher" + suffix)
    expect(p.get_by_role("textbox")).to_be_visible()
    invoked(p, "list_items")
    expect(p.locator("[data-index='0']").first).to_be_visible()
    settle(p, 150)


def history(p, url, out):
    open_history(p, url, WIDE)
    rows = p.get_by_role("option")
    preview = p.get_by_role("complementary", name="Entry preview")
    expect(preview.locator("code")).to_contain_text("buildPalette")
    assert 5 < rows.count() < 80, "history should virtualize loaded results"
    await_count = len(calls(p, "list_items"))
    shot(p, out, "main")
    rows.filter(has_text="رنگ‌ها").first.click()
    expect(preview).to_contain_text("پیش از انتشار")
    shot(p, out, "persian")
    rows.filter(has_text="Alpine sunset").first.click()
    expect(preview.locator("img")).to_be_visible()
    assert preview.locator("img").evaluate("el=>el.complete && el.naturalWidth>0")
    shot(p, out, "image")
    rows.filter(has_text="#10B981").first.click()
    expect(preview).to_contain_text("#10B981")
    rows.filter(has_text="Brand guide").first.click()
    expect(preview).to_contain_text("Tokens.json")
    p.keyboard.press("Control+f")
    expect(p.locator("#nexus-search")).to_be_focused()
    p.keyboard.press("ArrowDown")
    p.keyboard.press("Enter")
    assert invoked(p, "use_item")["mode"] == "copy_only"
    assert len(calls(p, "list_items")) == await_count


def filtering(p, url, out):
    open_history(p, url)
    rows = p.get_by_role("option")
    nav(p, "Code").click()
    query(p, kinds=["code"])
    expect(rows.first).to_contain_text("buildPalette")
    nav(p, "Studio").click()
    query(p, collection=1)
    nav(p, "Development").click()
    query(p, tags=[2])
    button(p, "Clear all").click()
    query(p, tags=[], kinds=[], collection=None)
    nav(p, "Sources").click()
    nav(p, "Code").last.click()
    query(p, source_app="Code.exe")
    button(p, "Clear all").click()
    query(p, source_app=None)
    for name, value in [("Pinned", "pinned"), ("Favourites", "favorites"),
                        ("Frequent", "frequent"), ("Today", "today"),
                        ("All", "all")]:
        nav(p, name).click()
        query(p, filter=value)
    search = p.locator("#nexus-search")
    search.fill("فارسی")
    query(p, text="فارسی", sort="relevance")
    expect(rows.first).to_contain_text("رنگ‌ها")
    search.fill("nothing-in-fixture")
    expect(p.get_by_text("No matches", exact=True)).to_be_visible()
    shot(p, out, "no-matches")
    button(p, "Clear search").click()
    query(p, text="")
    expect(rows.first).to_be_visible()


def stale_and_errors(p, url, out):
    open_history(p, url)
    search = p.locator("#nexus-search")
    p.evaluate("__qa.faults.list_items = {delay:650}")
    search.fill("studio@example.com")
    query(p, text="studio@example.com")
    search.fill("Alpine")
    search.press("Enter")
    assert not calls(p, "use_item"), "activated stale result"
    query(p, text="Alpine")
    expect(p.get_by_role("option").first).to_contain_text("Alpine")
    settle(p, 650)
    expect(p.get_by_role("option").first).to_contain_text("Alpine")
    p.evaluate("__qa.faults.list_items = {error:'Fixture read unavailable'}")
    search.fill("failure")
    expect(p.get_by_role("alert")).to_contain_text("Fixture read unavailable")
    search.press("Enter")
    assert not calls(p, "use_item")
    search.fill("Release notes")
    expect(p.get_by_role("option").first).to_contain_text("Release notes")
    expect(p.get_by_role("alert")).to_have_count(0)
    before = len(calls(p, "list_items"))
    p.evaluate("for(let i=0;i<25;i++) __qa.emit('history:changed')")
    invoked(p, "list_items", before + 1)
    settle(p, 220)
    assert len(calls(p, "list_items")) == before + 1, "burst was not coalesced"


def recovery(p, url, out):
    p.goto(url + "?fail-boot")
    expect(p.get_by_role("alert")).to_contain_text("Fixture initialization failed")
    button(p, "Retry").click()
    invoked(p, "bootstrap", 2)
    expect(p.get_by_role("option").first).to_be_visible()
    expect(p.get_by_role("alert")).to_have_count(0)
    p.evaluate("__qa.faults.list_items={error:'Fixture next page unavailable'}")
    p.get_by_role("listbox").evaluate("el=>el.scrollTop=el.scrollHeight")
    expect(p.get_by_role("alert")).to_contain_text("Fixture next page unavailable")
    before = len(calls(p, "list_items"))
    settle(p, 360)
    assert len(calls(p, "list_items")) == before, "pagination retry loop"
    button(p, "Retry").click()
    assert invoked(p, "list_items", before + 1)["query"]["cursor"]
    expect(p.get_by_role("alert")).to_have_count(0)


def settings_safety(p, url, out):
    open_history(p, url, (880, 560))
    button(p, "Favourite").click()
    assert invoked(p, "set_favorite")["favorite"]
    expect(button(p, "Favourite")).to_have_attribute("aria-pressed", "true")
    button(p, "Pin").click()
    assert not invoked(p, "set_pinned")["pinned"]
    expect(button(p, "Pin")).to_have_attribute("aria-pressed", "false")
    nav(p, "Settings").click()
    for section in ("Capture", "Privacy & security", "Shortcuts", "History & storage",
                    "Intelligence", "System", "Appearance"):
        nav(p, section).click()
        settle(p, 420)
        expect(p.get_by_role("region", name=section, exact=True)).to_be_in_viewport()
        geometry(p)
    recorder = button(p, "Change Open the quick picker shortcut")
    recorder.click()
    recorder.press("a")
    expect(recorder).to_have_attribute("aria-pressed", "true")
    recorder.press("Escape")
    expect(recorder).to_have_attribute("aria-pressed", "false")
    recorder.click()
    recorder.press("Control+Shift+j")
    p.wait_for_function("__qa.settings().hotkey_launcher==='CommandOrControl+Shift+J'")
    button(p, "Change passphrase").click()
    dialog = p.get_by_role("dialog")
    dialog.get_by_label("Current passphrase").fill("current-fixture")
    dialog.get_by_label("New passphrase", exact=True).fill("new-fixture")
    dialog.get_by_label("Confirm new passphrase", exact=True).fill("mismatched")
    expect(button(dialog, "Save")).to_be_disabled()
    button(dialog, "Cancel").click()
    expect(dialog).to_have_count(0)
    assert not calls(p, "vault_set_passphrase")
    button(p, "Unlock").click()
    dialog.get_by_label("Current passphrase").fill("fixture")
    button(dialog, "Unlock").click()
    expect(dialog).to_have_count(0)
    button(p, "Lock").click()
    expect(button(p, "Unlock")).to_be_visible()


def virtual_history(p, url, out):
    open_history(p, url, suffix="?rows=1500")
    history = p.get_by_role("listbox")
    history.evaluate("el=>el.scrollTop=el.scrollHeight")
    p.wait_for_function("__qa.calls.some(c => c.cmd==='list_items' && c.args.query.cursor)")
    assert calls(p, "list_items")[1]["query"]["cursor"]["id"] > 0
    settle(p, 250)
    assert history.evaluate("el=>el.scrollTop > 0"), "loading more reset the scroll position"
    assert p.get_by_role("option").count() < 80
    search = p.locator("#nexus-search")
    search.focus()
    for _ in range(24):
        search.press("ArrowDown")
    settle(p, 200)
    assert history.evaluate("""el=>{
      const row=document.getElementById(el.getAttribute('aria-activedescendant'));
      if(!row) return false;
      const r=row.getBoundingClientRect(), b=el.getBoundingClientRect();
      return r.top>=b.top-1 && r.bottom<=b.bottom+1;
    }"""), "active keyboard row is outside the visible list"


def menus_and_edits(p, url, out):
    open_history(p, url, size=(880, 560))
    button(p, "Recent").click()
    menu = p.get_by_role("menu")
    expect(menu).to_be_visible()
    shot(p, out, "sort-small")
    expect(menu.get_by_role("menuitemradio", name="Recent")).to_have_attribute("aria-checked", "true")
    menu.get_by_role("menuitemradio", name="Largest").click()
    query(p, sort="size")
    expect(p.get_by_role("option").first).to_contain_text("Alpine")
    button(p, "Largest").click()
    menu.get_by_role("menuitemradio", name="Recent").click()
    p.get_by_role("option").filter(has_text="Release notes").first.click()
    button(p, "Transform").click()
    expect(menu).to_be_visible()
    shot(p, out, "transform-small")
    expect(menu.get_by_role("menuitem", name="Summarise")).to_be_disabled()
    menu.get_by_role("menuitem", name="UPPERCASE", exact=True).click()
    draft = p.locator("textarea")
    expect(draft).to_have_value(re.compile("^RELEASE NOTES"))
    draft.fill("Reviewed synthetic text")
    draft.press("Enter")
    assert not calls(p, "use_item"), "editor Enter reached history"
    button(p, "Save").click()
    assert invoked(p, "update_item")["body"].strip() == "Reviewed synthetic text"
    expect(p.get_by_role("option").filter(has_text="Reviewed synthetic text").first).to_be_visible()


def selection_and_trash(p, url, out):
    open_history(p, url)
    rows = p.get_by_role("option")
    rows.nth(1).click()
    rows.nth(2).click(modifiers=["Control"])
    expect(p.get_by_text("2 selected", exact=True)).to_be_visible()
    button(p, "Move to trash").click()
    ids = invoked(p, "delete_items")["ids"]
    assert len(set(ids)) == 2
    nav(p, "Trash").click()
    query(p, filter="trash")
    button(p, "Delete forever").click()
    expect(p.get_by_role("dialog")).to_be_visible()
    button(p, "Cancel").click()
    expect(p.get_by_role("dialog")).to_have_count(0)
    assert not calls(p, "purge_items")
    button(p, "Restore").click()
    assert invoked(p, "restore_items")["ids"][0] in ids


def vault(p, url, out):
    open_history(p, url)
    nav(p, "Vault").click()
    query(p, filter="vault")
    expect(p.get_by_text("Encrypted entry", exact=True)).to_be_visible()
    expect(button(p, "Copy")).to_be_disabled()
    assert not any(c.get("reveal") for c in calls(p, "get_item"))
    shot(p, out, "vault")
    p.evaluate("__TAURI_INTERNALS__.invoke('vault_unlock')")
    button(p, "Reveal").click()
    expect(p.get_by_text("QA_ONLY_REVEALED", exact=True)).to_be_visible()
    p.evaluate("window.dispatchEvent(new Event('blur'))")
    expect(p.get_by_text("QA_ONLY_REVEALED", exact=True)).to_have_count(0)
    p.evaluate("__qa.faults.get_item = {delay:350}")
    button(p, "Reveal").click()
    p.evaluate("window.dispatchEvent(new Event('blur'))")
    settle(p, 500)
    expect(p.get_by_text("QA_ONLY_REVEALED", exact=True)).to_have_count(0)
    button(p, "Reveal").click()
    expect(p.get_by_text("QA_ONLY_REVEALED", exact=True)).to_be_visible()
    p.evaluate("__TAURI_INTERNALS__.invoke('vault_lock')")
    expect(p.get_by_text("QA_ONLY_REVEALED", exact=True)).to_have_count(0)
    expect(button(p, "Copy")).to_be_disabled()


def commands(p, url, out):
    open_history(p, url)
    p.keyboard.press("Control+k")
    dialog = p.get_by_role("dialog")
    expect(dialog).to_be_visible()
    prompt = dialog.get_by_role("textbox")
    expect(prompt).to_be_focused()
    shot(p, out, "commands")
    prompt.fill("Show pinned")
    prompt.press("Enter")
    query(p, filter="pinned")
    expect(dialog).to_have_count(0)
    emit(p, "hotkey:fired", "palette")
    expect(dialog).to_be_visible()
    prompt.fill("Run cleanup now")
    prompt.press("Enter")
    expect(button(dialog, "Cancel")).to_be_visible()
    button(dialog, "Cancel").click()
    expect(dialog).to_have_count(0)
    assert not calls(p, "run_maintenance")
    emit(p, "navigate", "/settings?confirm=clear")
    expect(dialog).to_contain_text("Clear the history?")
    button(dialog, "Cancel").click()
    assert not calls(p, "clear_history")
    expect(dialog).to_have_count(0)
    p.keyboard.press("Escape")
    expect(p.locator("#nexus-search")).to_be_visible()


def empty_and_sizes(p, url, out):
    open_history(p, url, suffix="?rows=0")
    expect(p.get_by_text("Your history is empty", exact=True)).to_be_visible()
    shot(p, out, "empty")
    open_history(p, url)
    for width, height in [(1440, 900), (1024, 640), (880, 560)]:
        p.set_viewport_size({"width": width, "height": height})
        shot(p, out, f"main-{width}")
        p.keyboard.press("Control+k")
        expect(p.get_by_role("dialog")).to_be_visible()
        settle(p, 250)
        geometry(p)
        p.keyboard.press("Escape")
        expect(p.get_by_role("dialog")).to_have_count(0)


def organizer(p, url, out):
    open_history(p, url)
    dialog = p.get_by_role("dialog")
    button(p, "New collection").click()
    expect(button(dialog, "Create")).to_be_disabled()
    dialog.get_by_placeholder("Collection name").fill("Prototype")
    button(dialog, "Colour Iris").click()
    button(dialog, "Create").click()
    assert invoked(p, "create_collection")["color"] == PALETTES["Iris"]
    expect(dialog).to_have_count(0)
    button(p, "Organize entry").click()
    radio(dialog, "Collections").click()
    button(dialog, "Add · Prototype").click()
    assert len(invoked(p, "add_to_collection")["ids"]) == 1
    expect(dialog).to_have_count(0)
    nav(p, "Prototype").click()
    query(p, collection=3)
    expect(p.get_by_role("option")).to_have_count(1)
    button(p, "Manage tags and collections").click()
    button(dialog, "Edit Prototype").click()
    dialog.get_by_placeholder("Collection name").fill("Review")
    button(dialog, "Save").click()
    assert invoked(p, "update_collection")["name"] == "Review"
    button(dialog, "Delete Review").click()
    button(dialog, "Cancel").click()
    assert not calls(p, "delete_collection")
    button(dialog, "Delete Review").click()
    button(dialog, "Delete").click()
    invoked(p, "delete_collection")
    query(p, collection=None)
    button(dialog, "Done").click()
    rows = p.get_by_role("option")
    rows.nth(0).click()
    rows.nth(1).click(modifiers=["Control"])
    button(p, "Organize selected entries").click()
    shot(p, out, "organize")
    button(dialog, "New tag").click()
    dialog.get_by_placeholder("Tag name").fill("Review")
    button(dialog, "Create and add").click()
    assert len(invoked(p, "tag_items")["ids"]) == 2
    expect(dialog).to_have_count(0)
    nav(p, "Review").click()
    expect(rows).to_have_count(2)
    button(p, "Organize entry").click()
    button(dialog, "Untag · Review").click()
    assert len(invoked(p, "untag_items")["ids"]) == 1
    expect(rows).to_have_count(1)


def capture_settings(p, url, out):
    open_history(p, url)
    toggle = button(p, "Toggle capture")
    expect(toggle).to_have_attribute("aria-pressed", "true")
    toggle.click()
    expect(toggle).to_have_attribute("aria-pressed", "false")
    p.wait_for_function("!__qa.settings().capture_enabled")
    toggle.click()
    p.wait_for_function("__qa.settings().capture_enabled")
    p.evaluate("__qa.faults.save_settings = {error:'Fixture write unavailable'}")
    toggle.click()
    expect(p.get_by_text("Fixture write unavailable", exact=True)).to_be_visible()
    expect(toggle).to_have_attribute("aria-pressed", "true")
    nav(p, "Settings").click()
    ignored = p.get_by_placeholder("Application.exe")
    ignored.fill("FixtureEditor.exe")
    ignored.press("Enter")
    assert invoked(p, "add_ignored_app")["name"] == "FixtureEditor.exe"
    button(p, "Stop ignoring FixtureEditor.exe").click()
    assert invoked(p, "remove_ignored_app")["name"] == "FixtureEditor.exe"
    button(p, "Close settings").click()
    assert not calls(p, "use_item")


def appearance(p, url, out):
    open_history(p, url, WIDE)
    nav(p, "Settings").click()
    expect(button(p, "Close settings")).to_be_visible()
    surfaces = set()
    for mode in ["Dark", "Light", "System"]:
        radio(p, mode).click()
        for name, seed in PALETTES.items():
            tile = button(p, name)
            tile.click()
            expect(tile).to_have_attribute("aria-pressed", "true")
            p.wait_for_function("""([palette,accent,theme])=>{
              const root=document.documentElement, s=__qa.settings();
              return root.dataset.palette===palette && s.accent===accent && s.theme===theme
                && root.classList.contains('dark')===(theme!=='light');
            }""", arg=[name.lower(), seed, mode.lower()])
            if mode != "System":
                css = p.evaluate("""()=> {
                  const s=getComputedStyle(document.documentElement);
                  return ['--bg','--surface','--accent'].map(k=>s.getPropertyValue(k).trim());
                }""")
                assert all(css)
                surfaces.add(tuple(css))
                shot(p, out, f"{name.lower()}-{mode.lower()}")
    assert len(surfaces) == 12, "all light and dark palette combinations must be distinct"
    for scheme in ["light", "dark"]:
        p.emulate_media(color_scheme=scheme)
        p.wait_for_function("dark=>document.documentElement.classList.contains('dark')===dark", arg=scheme == "dark")
    button(p, "Mint").click()
    p.set_viewport_size({"width": 880, "height": 560})
    shot(p, out, "settings-small")
    for name, value in [("Compact", "compact"), ("Roomy", "spacious"), ("Cosy", "comfortable")]:
        radio(p, name).click()
        p.wait_for_function("density=>__qa.settings().density===density", arg=value)
    button(p, "Close settings").click()
    expect(p.locator("#nexus-search")).to_be_visible()


def backup_and_provider(p, url, out):
    open_history(p, url)
    p.keyboard.press("Control+,")
    restore = button(p, "Restore backup")
    restore.click()
    invoked(p, "plugin:dialog|open")
    assert not calls(p, "restore_backup")
    p.evaluate(r"__qa.file = 'C:\\Fixture\\test.zip'")
    restore.click()
    dialog = p.get_by_role("dialog")
    expect(dialog).to_contain_text("Restore this backup?")
    shot(p, out, "confirm-restore")
    button(dialog, "Cancel").click()
    expect(dialog).to_have_count(0)
    assert not calls(p, "restore_backup")
    restore.click()
    button(dialog, "Prepare restore").click()
    assert invoked(p, "restore_backup")["path"] == r"C:\Fixture\test.zip"
    expect(button(p, "Quit Nexus")).to_be_visible()
    assert len(calls(p, "restore_backup")) == 1 and not calls(p, "quit_app")
    radio(p, "OpenAI").click()
    key = p.get_by_label("Provider API key")
    expect(key).to_have_attribute("type", "password")
    p.wait_for_function("__qa.settings().ai.provider==='openai'")
    before = len(calls(p, "save_settings"))
    key.press_sequentially("fixture-only", delay=20)
    key.press("Tab")
    settle(p, 380)
    assert len(calls(p, "save_settings")) == before, "provider draft autosaved"
    button(p, "Save key").click()
    expect(button(p, "Remove key")).to_be_visible()
    expect(key).to_have_value("")
    assert calls(p, "save_settings")[-1]["settings"]["ai"]["api_key"] == "fixture-only"
    assert p.evaluate("!('api_key' in __qa.settings().ai) && __qa.settings().ai.api_key_set")
    button(p, "Remove key").click()
    expect(button(p, "Remove key")).to_have_count(0)
    assert calls(p, "save_settings")[-1]["settings"]["ai"]["api_key"] == ""
    assert not p.evaluate("__qa.settings().ai.api_key_set")


def ai_consent(p, url, out):
    open_history(p, url)
    p.evaluate("""__qa.emit('settings:changed', {...__qa.settings(),
        ai:{...__qa.settings().ai, provider:'custom'}})""")
    dialog = p.get_by_role("dialog")
    button(p, "Summarise").click()
    expect(dialog).to_contain_text("custom")
    button(dialog, "Cancel").click()
    expect(dialog).to_have_count(0)
    assert not calls(p, "summarize_item")
    button(p, "Transform").click()
    p.get_by_role("menuitem", name="Explain", exact=True).click()
    expect(dialog).to_contain_text("custom")
    button(dialog, "Cancel").click()
    expect(dialog).to_have_count(0)
    assert not calls(p, "transform_text")
    nav(p, "Vault").click()
    expect(p.get_by_text("Encrypted entry", exact=True)).to_be_visible()
    expect(button(p, "Summarise")).to_have_count(0)
    expect(button(p, "Transform")).to_have_count(0)


def set_view(p, view):
    history = p.get_by_role("listbox")
    current = history.get_attribute("data-view")
    button(p, "History view").click()
    menu = p.get_by_role("menu")
    expect(menu.get_by_role("menuitemradio", name=current.title(), exact=True)).to_have_attribute(
        "aria-checked", "true"
    )
    menu.get_by_role("menuitemradio", name=view.title(), exact=True).click()
    expect(history).to_have_attribute("data-view", view)
    assert p.evaluate("localStorage.getItem('nexus.historyView')") == view
    expect(p.get_by_role("option").first).to_be_visible()
    geometry(p)


def history_views(p, url, out):
    """Presentation changes must not alter filtering, selection or keyboard focus."""
    open_history(p, url, WIDE)
    history = p.get_by_role("listbox")
    active = p.locator('[role=option][data-active=true]')
    expect(history).to_have_attribute("data-view", "list")
    expect(history).to_have_attribute("data-columns", "1")
    p.locator("#entry-245").click()
    before = len(calls(p, "list_items"))
    for mode in ("gallery", "grid"):
        set_view(p, mode)
        expect(active).to_have_id("entry-245")
        columns = int(history.get_attribute("data-columns"))
        assert (2 <= columns <= 4 if mode == "gallery" else columns == 3), columns
        expect(history).to_be_focused()
        shot(p, out, mode)
        for key, offset in (("ArrowDown", columns), ("ArrowUp", 0), ("ArrowRight", 1),
                            ("ArrowLeft", 0), ("j", 1), ("k", 0)):
            p.keyboard.press(key)
            expect(active).to_have_id(f"entry-{245 - offset}")
        p.keyboard.press("Enter")
        assert invoked(p, "use_item", 1 if mode == "gallery" else 2) == {
            "id": 245, "mode": "copy_only"
        }
        search = p.locator("#nexus-search")
        search.focus()
        search.press("ArrowRight")
        expect(active).to_have_id("entry-245")
    assert len(calls(p, "list_items")) == before, "switching views reissued a query"
    p.locator("#entry-244").click(modifiers=["Control"])
    expect(p.locator('[role=option][aria-selected=true]')).to_have_count(2)
    set_view(p, "list")
    expect(p.locator('[role=option][aria-selected=true]')).to_have_count(2)
    p.locator("#entry-247").click()
    p.locator("#entry-244").click(modifiers=["Shift"])
    expect(p.locator('[role=option][aria-selected=true]')).to_have_count(4)
    for view in ("grid", "gallery", "list"):
        if history.get_attribute("data-view") != view:
            set_view(p, view)
        p.reload()
        expect(history).to_have_attribute("data-view", view)
        if view != "list":
            for w, h in ((880, 560), (1920, 1080), WIDE):
                p.set_viewport_size({"width": w, "height": h})
                settle(p, 140)
                geometry(p)
                cols = int(history.get_attribute("data-columns"))
                assert (cols == 3 if view == "grid" else 1 <= cols <= 4), (w, cols)
                assert history.evaluate("e=>e.scrollWidth<=e.clientWidth + 1"), (view, w)
                if w == 880:
                    shot(p, out, view + "-small")
    p.evaluate("localStorage.setItem('nexus.historyView','not-a-view')")
    p.reload()
    expect(history).to_have_attribute("data-view", "list")


def gallery_images(p, url, out):
    """Exercise only fake PNGs. No disk images or system clipboard are used."""
    open_history(p, url, WIDE, "?rows=7000&images")
    assert p.evaluate("__qa.stats().total") == 7000
    history = p.get_by_role("listbox")
    assert invoked(p, "get_image")["id"] == 7000
    assert not calls(p, "get_image_thumbnail")
    set_view(p, "gallery")
    invoked(p, "get_image_thumbnail", 2)
    p.wait_for_function("__qa.thumbs.active === 0")
    visible = history.evaluate("""el => {
      const b = el.getBoundingClientRect();
      return [...el.querySelectorAll('.nx-tile-image')].filter(node => {
        const r = node.getBoundingClientRect();
        return r.bottom >= b.top && r.top <= b.bottom;
      }).map(node => Number(node.closest('[role=option]').id.split('-')[1]));
    }""")
    upgraded = [x["id"] for x in calls(p, "get_image_thumbnail")]
    assert len(upgraded) == len(set(upgraded)) and set(upgraded) <= set(visible), (upgraded, visible)
    assert 2 <= len(upgraded) < p.get_by_role("option").count()
    assert p.evaluate("__qa.thumbs.peak") == 2
    p.wait_for_function("""() => {
      const el = document.querySelector('#entry-7000 img');
      return el?.complete && el.naturalWidth === 480 && el.naturalHeight === 270;
    }""")
    assert {x["id"] for x in calls(p, "get_image")} == {7000}
    shot(p, out, "gallery-photos")
    p.locator("#entry-6999").click()
    p.wait_for_function("__qa.calls.some(c=>c.cmd==='get_image' && c.args.id===6999)")
    expect(p.locator("#entry-6999")).to_have_attribute("data-active", "true")
    set_view(p, "grid")
    expect(history).to_have_attribute("data-columns", "3")
    # Walk every page of the 7,000-row fixture. ScrollHeight changes only
    # after React commits the emitted page; do not race it with a fixed timer.
    page_size = calls(p, "list_items")[0]["query"]["limit"]
    pages = (7000 + page_size - 1) // page_size
    mounted = []
    for page in range(1, pages + 1):
        snapshot = history.evaluate("""el=>{
          const ids=[...el.querySelectorAll('[role=option]')].map(node=>node.id);
          el.scrollTop = el.scrollHeight;
          return {height:el.scrollHeight,unique:ids.length===new Set(ids).size,count:ids.length};
        }""")
        assert snapshot["unique"] and 0 < snapshot["count"] < page_size, snapshot
        mounted.append(snapshot["count"])
        if page < pages:
            p.wait_for_function("h=>document.querySelector('#nexus-history').scrollHeight>h",
                                arg=snapshot["height"])
    last = p.locator("#entry-1")
    expect(last).to_be_in_viewport()
    last.click()
    p.wait_for_function("__qa.calls.some(c=>c.cmd==='get_image' && c.args.id===1)")
    assert len(calls(p, "list_items")) == pages
    assert len(calls(p, "get_image_thumbnail")) == len(upgraded)
    assert {x["id"] for x in calls(p, "get_image")} == {7000, 6999, 1}
    # A failed upgrade must retain the small thumbnail without loading an
    # original for every card, even after changing layout at the bottom.
    p.evaluate("__qa.faults.get_image_thumbnail={error:'Synthetic image unavailable'}")
    set_view(p, "gallery")
    expect(last).to_be_in_viewport()
    failed_id = invoked(p, "get_image_thumbnail", len(upgraded) + 1)["id"]
    expect(p.locator(f"#entry-{failed_id} img")).to_have_attribute("src", re.compile("^data:image/svg"))
    p.wait_for_function("__qa.thumbs.active === 0")
    assert {x["id"] for x in calls(p, "get_image")} == {7000, 6999, 1}
    assert p.evaluate("__qa.thumbs.peak") <= 2
    (out / "views.json").write_text(json.dumps({
        "scope": "Synthetic image rows; Chromium renderer and fixture IPC only",
        "rows": 7000, "grid_pages": pages, "max_sampled_grid_options": max(mounted),
        "first_gallery_upgrades": len(upgraded),
        "peak_thumbnail_ipc": p.evaluate("__qa.thumbs.peak"),
        "originals_requested": sorted({x["id"] for x in calls(p, "get_image")}),
    }, indent=2), encoding="utf-8")


def mixed_search(p, url, out):
    """Assert IPC sort selection, stale-result safety and display, not SQLite ranking."""
    for launcher in (False, True):
        if launcher:
            open_launcher(p, url, suffix="&search-samples")
            search = p.get_by_role("textbox")
            preview = p.locator(".nx-quick-preview")
        else:
            open_history(p, url, suffix="?search-samples")
            search = p.locator("#nexus-search")
            preview = p.locator(".nx-inspector")
        rows = p.get_by_role("option")
        expect(rows).to_have_count(4)
        expect(rows.first).to_contain_text("Quarterly")
        query(p, text="", sort="recent")
        p.evaluate("__qa.faults.list_items = {hold:true}")
        term = "كيهان aur"  # Arabic letter variants in a mixed Persian/Latin prefix
        search.fill(term)
        expect(search).to_have_attribute("aria-busy", "true")
        expect(rows).to_have_count(0)
        expect(preview).not_to_contain_text("Quarterly")
        search.press("Enter")
        query(p, text=term, sort="relevance")
        assert not calls(p, "use_item")
        p.evaluate("__qa.release()")
        expect(rows).to_have_count(2)
        expect(rows.first).to_contain_text("کیهان Aurora")
        expect(search).to_have_attribute("aria-busy", "false")
        shot(p, out, "search-quick" if launcher else "search-main")
        if not launcher:
            button(p, "Best match").click()
            p.get_by_role("menuitemradio", name="Recent", exact=True).click()
            query(p, sort="recent")
            expect(rows.first).to_contain_text("Quarterly")
            term = "کیهان Aurora"
            search.fill(term)
            query(p, text=term, sort="recent")
            expect(rows.first).to_contain_text("Quarterly")
            button(p, "Recent").click()
            p.get_by_role("menuitemradio", name="Best match", exact=True).click()
            query(p, sort="relevance")
            expect(rows.first).to_contain_text("کیهان Aurora")
        for missing, sort in (("کیهان no-such-row", "relevance"), ("🧭", "recent")):
            search.fill(missing)
            query(p, text=missing, sort=sort)
            expect(p.get_by_text("No matches", exact=True)).to_be_visible()
            expect(rows).to_have_count(0)
            search.press("Enter")
            assert not calls(p, "use_item")
        search.fill("")
        query(p, text="", sort="recent")
        expect(rows).to_have_count(4)


def launcher_edges(p, url, out):
    """Straight-edge stripe and corner alpha checks, not a DWM capture."""
    pixel_check = (HERE / "launcher-pixels.js").read_text(encoding="utf-8")
    open_launcher(p, url)
    cdp = p.context.new_cdp_session(p)
    frames = []
    try:
        cdp.send("Emulation.setDefaultBackgroundColorOverride", {
            "color": {"r": 0, "g": 0, "b": 0, "a": 0}
        })
        for width, height in (LAUNCHER, (560, 360)):
            for scale in (1, 1.25, 1.5):
                cdp.send("Emulation.setDeviceMetricsOverride", {
                    "width": width, "height": height, "deviceScaleFactor": scale, "mobile": False
                })
                for scheme in ("dark", "light"):
                    p.emulate_media(color_scheme=scheme)
                    p.wait_for_function("dark=>document.documentElement.classList.contains('dark')===dark",
                                        arg=scheme == "dark")
                    settle(p, 250)
                    expect(p.locator(".nx-picker")).to_be_visible()
                    rect = p.locator(".nx-picker").bounding_box()
                    assert rect == {"x": 0, "y": 0, "width": width, "height": height}, rect
                    pixels = cdp.send("Page.captureScreenshot", {"format": "png"})["data"]
                    result = p.evaluate(pixel_check, {
                        "pixels": pixels,
                        "guard": round(24 * scale), "depth": round(8 * scale)
                    })
                    assert (result["width"], result["height"]) == (width * scale, height * scale), result
                    result.update(viewport=[width, height], scale=scale, scheme=scheme)
                    frames.append(result)
                    if width == LAUNCHER[0] and scale == 1.25:
                        (out / "screens" / f"launcher-125-{scheme}.png").write_bytes(base64.b64decode(pixels))
    finally:
        cdp.send("Emulation.setDefaultBackgroundColorOverride")
        cdp.send("Emulation.clearDeviceMetricsOverride")
        cdp.detach()
        (out / "perimeter.json").write_text(json.dumps({
            "scope": "Chromium RGBA screenshots, synthetic IPC; no native WebView2 or DWM",
            "frames": frames,
        }, indent=2), encoding="utf-8")
    for frame in frames:
        for edge in frame["edges"].values():
            assert edge["nonOpaque"] == edge["longestWhiteBand"] == 0, frame


def launcher(p, url, out):
    open_launcher(p, url)
    search = p.get_by_role("textbox")
    expect(search).to_be_focused()
    shot(p, out, "launcher")
    search.press("Tab")
    query(p, kinds=["text"])
    search.press("Control+3")
    query(p, kinds=["code"])
    search.press("Escape")
    query(p, kinds=[])
    p.evaluate("__qa.faults.list_items = {delay:500}")
    search.fill("alpha")
    query(p, text="alpha")
    search.fill("Alpine")
    search.press("Enter")
    assert not calls(p, "use_item")
    query(p, text="Alpine")
    settle(p, 570)
    expect(p.locator("[data-index='0']").first).to_contain_text("Alpine")
    p.evaluate("__qa.faults.use_item = {delay:450}")
    search.press("Enter")
    search.press("Enter")
    search.press("Shift+Enter")
    assert invoked(p, "use_item")["mode"] == "paste"
    settle(p, 520)
    assert len(calls(p, "use_item")) == 1, "duplicate launcher activation"
    emit(p, "hotkey:fired", "launcher")
    expect(search).to_have_value("")
    query(p, text="")
    settle(p, 150)
    search.press("ArrowDown")
    search.press("Shift+Enter")
    assert invoked(p, "use_item", 2)["mode"] == "copy_plain"
    p.evaluate("__qa.emit('settings:changed', {...__qa.settings(), paste_on_select:false, theme:'light', accent:'#6366f1'})")
    p.wait_for_function("document.documentElement.dataset.palette==='iris' && !document.documentElement.classList.contains('dark')")
    search.press("Enter")
    assert invoked(p, "use_item", 3)["mode"] == "copy_only"
    p.set_viewport_size({"width": 560, "height": 360})
    shot(p, out, "launcher-small")
    search.press("Escape")
    invoked(p, "hide_launcher")
    emit(p, "hotkey:fired", "launcher")
    settle(p, 220)
    expect(search).to_be_focused()
    button(p, "Open the full window").click()
    invoked(p, "show_main")


CASES = [history, history_views, gallery_images, mixed_search, filtering, stale_and_errors, recovery, virtual_history, menus_and_edits,
         settings_safety,
         selection_and_trash, vault, commands, organizer, capture_settings,
         empty_and_sizes, appearance,
         backup_and_provider, ai_consent, launcher, launcher_edges]


@contextlib.contextmanager
def session(browser, url, out, name, video_dir=None):
    capture = {}
    if video_dir:
        w, h = LAUNCHER if name == "launcher" else WIDE
        capture = dict(record_video_dir=video_dir, record_video_size={"width": w, "height": h},
                       viewport={"width": w, "height": h})
    ctx = browser.new_context(color_scheme="dark", locale="en-US", timezone_id="Asia/Tehran",
                              service_workers="block", **capture)
    errors = []

    def local_only(route):
        if route.request.url.startswith(url):
            route.continue_()
        else:
            errors.append("Blocked external request to " + str(urlsplit(route.request.url).hostname))
            route.abort()

    ctx.route("**/*", local_only)
    ctx.add_init_script(path=HERE / "tauri.js")
    p = ctx.new_page()
    p.set_default_timeout(5000)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
    try:
        yield p
        errors.extend(p.evaluate("__qa.unexpected"))
        if errors:
            raise AssertionError(errors)
    except Exception:
        p.screenshot(path=out / "screens" / ("failure-" + name + ".png"))
        if errors:
            print("Page errors:", errors, flush=True)
        raise
    finally:
        ctx.close()


def record_tour(browser, url, out):
    """Capture actual, unmodified renderer frames. Trim startup, pad the smaller
    launcher to canvas size without stretching it, then concatenate and verify."""
    import time
    with tempfile.TemporaryDirectory(prefix="nexus-record-") as temp:
        clips = []
        for name in ("history", "settings", "launcher"):
            with session(browser, url, out, name, temp) as p:
                video = p.video
                if name == "launcher":
                    open_launcher(p, url)
                else:
                    open_history(p, url, WIDE)
                    if name == "settings":
                        nav(p, "Settings").click()
                        expect(button(p, "Mint")).to_be_visible()
                settle(p, 350)
                start = time.monotonic()
                p.mouse.move(1, 1)
                settle(p, 1100)
                if name == "history":
                    rows = p.get_by_role("option")
                    for mode in ("gallery", "grid", "list"):
                        set_view(p, mode)
                        if mode == "gallery":
                            p.locator("#entry-245").click()
                        p.mouse.move(1, 1)
                        settle(p, 1200)
                    for text in ["Alpine sunset", "#10B981", "رنگ‌ها"]:
                        rows.filter(has_text=text).first.click()
                        p.mouse.move(1, 1)
                        settle(p, 1150)
                    search = p.locator("#nexus-search")
                    search.press_sequentially("Release notes", delay=80)
                    query(p, text="Release notes")
                    settle(p, 800)
                    button(p, "Clear search").click()
                    query(p, text="")
                    settle(p, 500)
                    button(p, "Transform").click()
                    expect(p.get_by_role("menu")).to_be_visible()
                    settle(p, 1050)
                    p.keyboard.press("Escape")
                    expect(p.get_by_role("menu")).to_have_count(0)
                    p.keyboard.press("Control+k")
                    palette = p.get_by_role("dialog")
                    expect(palette).to_be_visible()
                    settle(p, 1000)
                    palette.get_by_role("textbox").press_sequentially("Show pinned", delay=90)
                    settle(p, 600)
                    p.keyboard.press("Enter")
                    query(p, filter="pinned")
                    settle(p, 900)
                    nav(p, "Vault").click()
                    expect(p.get_by_text("Encrypted entry", exact=True)).to_be_visible()
                    settle(p, 1100)
                elif name == "settings":
                    for palette in ("Iris", "Steel", "Rose", "Copper", "Graphite", "Mint"):
                        button(p, palette).click()
                        expect(button(p, palette)).to_have_attribute("aria-pressed", "true")
                        settle(p, 900)
                    radio(p, "Light").click()
                    settle(p, 900)
                    button(p, "Iris").click()
                    settle(p, 900)
                    for section in ["Privacy & security", "Shortcuts", "History & storage"]:
                        nav(p, section).click()
                        settle(p, 1000)
                    button(p, "Close settings").click()
                    settle(p, 1200)
                else:
                    search = p.get_by_role("textbox")
                    search.press("ArrowDown")
                    settle(p, 750)
                    search.press("ArrowDown")
                    settle(p, 850)
                    search.press("Control+4")
                    query(p, kinds=["image"])
                    settle(p, 1100)
                    search.press("Escape")
                    query(p, kinds=[])
                    search.press_sequentially("buildPalette", delay=95)
                    query(p, text="buildPalette")
                    settle(p, 1200)
                geometry(p)
                elapsed = time.monotonic() - start
            path = video.path()
            args = ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                    "-of", "csv=p=0", str(path)]
            seconds = float(subprocess.check_output(args, text=True).strip())
            assert seconds > 4, "recording too short"
            clips.append((path, max(0, seconds - elapsed)))
        filters = []
        args = ["ffmpeg", "-loglevel", "error", "-y"]
        for n, (path, start) in enumerate(clips):
            args.extend(["-i", str(path)])
            filters.append(
                f"[{n}:v]trim=start={start:.3f},setpts=PTS-STARTPTS,"
                f"pad={WIDE[0]}:{WIDE[1]}:(ow-iw)/2:(oh-ih)/2:color=0x0d1414,"
                f"setsar=1,fps=25,format=yuv420p[v{n}]"
            )
        filters.append("[v0][v1][v2]concat=n=3:v=1:a=0[v]")
        target = out / "tour.mp4"
        subprocess.run(args + ["-filter_complex", ";".join(filters), "-map", "[v]",
                              "-c:v", "libx264", "-threads", "3", "-crf", "16",
                              "-movflags", "+faststart", "-metadata",
                              "title=Nexus Clipboard | Chromium renderer, synthetic data",
                              str(target)], check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(target),
                        "-f", "null", "-"], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--browser", default=None, help="Custom Chromium executable (optional)")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--video", action="store_true")
    parser.add_argument("--only", nargs="+", choices=[c.__name__ for c in CASES] + ["video"])
    args = parser.parse_args()
    dist, out = args.dist.resolve(), args.output.resolve()
    if not (dist / "index.html").is_file():
        parser.error("Run pnpm build first")
    (out / "screens").mkdir(parents=True, exist_ok=True)
    manifest = hashlib.sha256()
    for path in sorted(dist.rglob("*")):
        if path.is_file():
            manifest.update(path.relative_to(dist).as_posix().encode())
            manifest.update(path.read_bytes())
    report = {"scope": "React renderer · synthetic Tauri IPC · no native integrations",
              "dist_sha256": manifest.hexdigest(), "cases": {}}
    with serve(dist) as url, sync_playwright() as pl:
        browser = pl.chromium.launch(executable_path=args.browser, headless=True)
        report["chromium"] = browser.version
        try:
            for case in CASES:
                name = case.__name__
                if args.only and name not in args.only:
                    continue
                try:
                    with session(browser, url, out, name) as p:
                        case(p, url, out)
                except Exception as exc:
                    traceback.print_exc()
                    report["cases"][name] = "FAIL: " + type(exc).__name__
                else:
                    report["cases"][name] = "PASS"
                print(name, report["cases"][name], flush=True)
            if args.video or (args.only and "video" in args.only):
                record_tour(browser, url, out)
                report["video"] = "tour.mp4"
        finally:
            browser.close()
            (out / "ui.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    if any(result != "PASS" for result in report["cases"].values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
