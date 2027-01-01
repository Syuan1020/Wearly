"""Offline HTTP handler checks, with isolated storage and no API credentials."""
import io
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

import app


class Request:
    def __init__(self, data):
        self.data = data
        self.result = io.BytesIO()

    def makefile(self, *args):
        return io.BytesIO(self.data)

    def sendall(self, data):
        self.result.write(data)


def call(path, payload=None):
    body = json.dumps(payload).encode() if payload is not None else b''
    method = 'POST' if body else 'GET'
    headers = (f'{method} {path} HTTP/1.0\r\nHost: {app.HOST}\r\n'
               f'Content-Type: application/json\r\nContent-Length: {len(body)}\r\n\r\n')
    req = Request(headers.encode() + body)
    app.Handler(req, ('127.0.0.1', 0), None)
    head, content = req.result.getvalue().split(b'\r\n\r\n', 1)
    assert b' 200 ' in head, path
    return json.loads(content) if path in ('/state', '/api') else content


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp, patch.object(app, 'KEY', ''), \
            patch.object(app, 'DB', Path(tmp)/'closet.db'), \
            patch.object(app.catalog, 'DB', Path(tmp)/'catalog.db'):
        assert b'poseOutput' in call('/')
        assert call('/items.png').startswith(b'\x89PNG')
        assert b'poseLayers' in call('/photo_pose.js')
        state = call('/state')
        assert len(state['items']) == 9 and not state['ai']
        plan = dict(op='plan', q='日系', demo=True, temp=24, locks={}, count=3)
        looks = call('/api', plan)['looks']
        assert len(looks) == 3 and all(len(row['ids']) == 3 for row in looks)
        top = looks[0]['ids'][0]
        plan['locks'] = {'上衣': top}
        assert all(row['ids'][0] == top for row in call('/api', plan)['looks'])
        assert call('/api', {'op': 'albumList'})['rows'] == []
        print('PASS: static assets, empty album, demo wardrobe, planning and locked top.')
