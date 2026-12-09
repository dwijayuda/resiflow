"""Disposable CI-only HTTPS static host; never a production deployment."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import ssl, subprocess, tempfile, os
class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm"}
    def list_directory(self, path):
        self.send_error(404)
        return None
    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
root = Path("dist-legacy-test" if os.environ.get("R0_LEGACY_HARNESS") == "1" else "dist").resolve()
assert (root / "index.html").is_file(), "Extract the verified dist artifact first"
with tempfile.TemporaryDirectory() as tmp:
    cert, key = Path(tmp)/"cert.pem", Path(tmp)/"key.pem"
    subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost,IP:127.0.0.1","-keyout",str(key),"-out",str(cert)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    server=ThreadingHTTPServer(("127.0.0.1",4174),partial(Handler,directory=str(root)))
    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert,key)
    server.socket=context.wrap_socket(server.socket,server_side=True)
    server.serve_forever()
