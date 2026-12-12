#!/usr/bin/env python3
"""Most między Claude Botem a Claude'em w aplikacji Claude.
  python3 most.py wait [sekundy]   - czeka na pytanie bota i je wypisuje (albo TIMEOUT)
  python3 most.py answer ID < odp  - zapisuje odpowiedź (JSON) dla pytania ID
  python3 most.py stop             - Claude przestaje słuchać
"""
import json, os, sys, time, glob, datetime

D = os.path.dirname(os.path.abspath(__file__))
REQ = os.path.join(D, 'requests')
RES = os.path.join(D, 'responses')
HB = os.path.join(D, 'claude-online.json')


def heartbeat():
    with open(HB + '.tmp', 'w') as f:
        json.dump({'time': datetime.datetime.now(datetime.timezone.utc).isoformat()}, f)
    os.replace(HB + '.tmp', HB)


def wait(seconds):
    os.makedirs(REQ, exist_ok=True)
    end = time.time() + seconds
    last_hb = 0
    while time.time() < end:
        if time.time() - last_hb > 20:
            heartbeat(); last_hb = time.time()
        # pomijamy pytania, na które odpowiedź już czeka (bot jeszcze jej nie odebrał)
        files = sorted(f for f in glob.glob(os.path.join(REQ, '*.json'))
                       if not os.path.exists(os.path.join(RES, os.path.basename(f))))
        if files:
            with open(files[0]) as f:
                req = json.load(f)
            print(f"PYTANIE {req['id']}")
            for m in req['messages']:
                print(f"--- {m['role']} ---")
                print(m['content'])
            print('--- koniec ---')
            print(f"Odpowiedz: python3 most.py answer {req['id']} <<'EOF'\n{{...JSON...}}\nEOF")
            return
        time.sleep(0.5)
    heartbeat()
    print('TIMEOUT')


def answer(rid):
    text = sys.stdin.read().strip()
    json.loads(text)  # sprawdź, czy to poprawny JSON, zanim bot go dostanie
    os.makedirs(RES, exist_ok=True)
    path = os.path.join(RES, f'{rid}.json')
    with open(path + '.tmp', 'w') as f:
        json.dump({'content': text}, f)
    os.replace(path + '.tmp', path)
    try:
        os.remove(os.path.join(REQ, f'{rid}.json'))
    except OSError:
        pass  # brak zgody na usuwanie albo bot już sprzątnął – bot i tak usuwa pytanie po odebraniu odpowiedzi
    heartbeat()
    print('WYSŁANO')


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'wait'
    if cmd == 'wait':
        wait(float(sys.argv[2]) if len(sys.argv) > 2 else 160)
    elif cmd == 'answer':
        answer(sys.argv[2])
    elif cmd == 'stop':
        try: os.remove(HB)
        except FileNotFoundError: pass
        print('ZATRZYMANO')
