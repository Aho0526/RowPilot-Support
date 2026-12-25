#!/usr/bin/env python3
"""
RowPilot Support — カスタム静的サーバー
- 404 エラー時に /404.html を返す
- ポート: 8000（デフォルト）
"""

import os
import sys
import signal
import urllib.request
import urllib.error
from http.server import HTTPServer, SimpleHTTPRequestHandler

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
API_ORIGIN = os.environ.get('ROWPILOT_API_ORIGIN', 'http://127.0.0.1:8787').rstrip('/')


class CustomHandler(SimpleHTTPRequestHandler):
    R2_MEDIA_PREFIXES = (
        '/KTHSRC/2026/Movies/',
        '/KTHSRC/2026/pictures/',
        '/KTHSRC/2026/kasuityou/',
    )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def _proxy_web_api(self):
        if not self.path.startswith('/web-api/'):
            return False
        if self.command != 'OPTIONS' and self.headers.get('X-RowPilot-Web') != '1':
            self.send_response(403)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"error":"Invalid web API request"}')
            return True
        stripped = self.path[len('/web-api'):] or '/'
        target = f'{API_ORIGIN}{stripped}'
        length = int(self.headers.get('Content-Length', 0) or 0)
        body = self.rfile.read(length) if length > 0 else None
        req = urllib.request.Request(target, data=body, method=self.command)
        for k, v in self.headers.items():
            if k.lower() not in ('host', 'content-length', 'accept-encoding'):
                req.add_header(k, v)
        req.add_header('X-RowPilot-Proxy-Prefix', '/web-api')
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                status = resp.status
                resp_headers = resp.headers.items()
                resp_body = resp.read()
        except urllib.error.HTTPError as e:
            status = e.code
            resp_headers = e.headers.items()
            resp_body = e.read()
        except Exception as e:
            self.send_response(502)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(f'{{"error":"Local API proxy error: {e}"}}'.encode('utf-8'))
            return True

        self.send_response(status)
        for k, v in resp_headers:
            if k.lower() in ('transfer-encoding', 'content-encoding', 'content-length'):
                continue
            self.send_header(k, v)
        self.send_header('Content-Length', str(len(resp_body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(resp_body)
        return True

    def _maybe_redirect_r2_media(self):
        req_path = self.path.split('?', 1)[0]
        if req_path.startswith(self.R2_MEDIA_PREFIXES):
            local_file = self.translate_path(self.path)
            if not os.path.exists(local_file):
                self.send_response(302)
                self.send_header('Location', f'https://rowpilot.jp{self.path}')
                self.end_headers()
                return True
        return False

    def do_GET(self):
        if self._proxy_web_api():
            return
        if self._maybe_redirect_r2_media():
            return
        super().do_GET()

    def do_HEAD(self):
        if self._proxy_web_api():
            return
        if self._maybe_redirect_r2_media():
            return
        super().do_HEAD()

    def do_POST(self):
        if self._proxy_web_api():
            return
        self.send_error(405)

    def do_PUT(self):
        if self._proxy_web_api():
            return
        self.send_error(405)

    def do_DELETE(self):
        if self._proxy_web_api():
            return
        self.send_error(405)

    def do_OPTIONS(self):
        if self._proxy_web_api():
            return
        self.send_error(405)

    def send_error(self, code, message=None, explain=None):
        """404 のみカスタムページを返す。それ以外は標準動作。"""
        if code == 404:
            custom_path = os.path.join(ROOT_DIR, '404.html')
            if os.path.isfile(custom_path):
                self.send_response(404)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.end_headers()
                with open(custom_path, 'rb') as f:
                    self.wfile.write(f.read())
                return
        super().send_error(code, message, explain)

    def log_message(self, format, *args):
        status = args[1] if len(args) > 1 else '-'
        color = '\033[91m' if status.startswith(('4', '5')) else '\033[92m'
        reset = '\033[0m'
        print(f"  {color}{self.address_string()} [{self.log_date_time_string()}] {format % args}{reset}")


def main():
    server = HTTPServer(('', PORT), CustomHandler)
    print(f"\033[96m")
    print(f"  RowPilot Dev Server")
    print(f"  ─────────────────────────────────────────")
    print(f"  → http://localhost:{PORT}/")
    print(f"  → http://localhost:{PORT}/KTHSRC/2026/ (高知工業漕艇部 2026 HP)")
    print(f"  → http://localhost:{PORT}/dev/          (Dev Portal)")
    print(f"  → http://localhost:{PORT}/dev/crime-avoiding-game/ (犯罪回避ゲーム)")
    print(f"  → http://localhost:{PORT}/dev/game/     (ハコゲーム)")
    print(f"  → http://localhost:{PORT}/dev/edu/trial-admission/ (体験入学生徒用ゲーム)")
    print(f"  → http://localhost:{PORT}/a                 (体験入学ショートカット)")
    print(f"  → http://localhost:{PORT}/dev/statement-of-purpose/ (Pause)")
    print(f"  → http://localhost:{PORT}/dev/document/ (Pause)")
    print(f"  → http://localhost:{PORT}/dev/count/    (文化祭カウント - Pause)")
    print(f"  ─────────────────────────────────────────")
    print(f"  Ctrl+C で停止")
    print(f"\033[0m")

    def shutdown(sig, frame):
        print('\n\033[93m  サーバーを停止しました\033[0m\n')
        server.server_close()
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    server.serve_forever()


if __name__ == '__main__':
    main()
