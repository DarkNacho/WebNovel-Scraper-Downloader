// Styles of the in-page panel, inside its shadow root (the page's CSS does
// not reach it, and it does not touch the page).
export const PANEL_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .fab { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; display: flex; gap: 8px;
    align-items: center; padding: 10px 16px; border: 0; border-radius: 999px; cursor: pointer;
    background: #2f5bea; color: #fff; font-size: 14px; font-weight: 600;
    box-shadow: 0 6px 20px rgba(0,0,0,.25); }
  .fab:hover { background: #2448c4; }
  .card { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; width: 300px;
    padding: 14px 16px; border-radius: 12px; background: #fff; color: #1c1f26;
    box-shadow: 0 10px 30px rgba(0,0,0,.25); font-size: 13px; line-height: 1.4; }
  .head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-weight: 700; }
  .head .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .close { border: 0; background: none; cursor: pointer; font-size: 18px; line-height: 1; color: #6b7280; }
  p { margin: 0; }
  .muted { color: #6b7280; }
  .msg { margin: 6px 0; word-break: break-word; }
  .msg.error { color: #b42318; }
  .bar { height: 6px; border-radius: 3px; background: #e5e7eb; overflow: hidden; margin: 8px 0 4px; }
  .bar > div { height: 100%; background: #2f5bea; transition: width .2s; }
  .btn { width: 100%; margin-top: 10px; padding: 8px 10px; border-radius: 8px; border: 0; cursor: pointer;
    font-size: 13px; font-weight: 600; background: #2f5bea; color: #fff; }
  .btn:hover { background: #2448c4; }
  .btn.secondary { background: #eef0f4; color: #1c1f26; }
  .btn.secondary:hover { background: #e2e5eb; }
  .btn:disabled { opacity: .5; cursor: default; }
`;
