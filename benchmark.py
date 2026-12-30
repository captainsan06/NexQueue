"""Run against a fresh, idle local instance with three workers."""
from verify import state, send, wait
import time
nodes=sorted(state()['Nodes'])
assert len(nodes)==3 and all(n['Active'] for n in state()['Nodes'].values())
assert not any(j['State'] in ('Queued','Running') for j in state()['Jobs'])
for count in (1,3):
    paused=[]
    try:
        for name in nodes[count:]:
            send(Op='toggle',Name=name)
            paused.append(name)
        start=time.monotonic()
        end=send(Kind='Matrix',Count=50)
        while True:
            batch=state()['Jobs'][end-50:end]
            if all(j['State']=='Done' for j in batch):break
            if time.monotonic()-start>180:raise TimeoutError()
            time.sleep(.05)
        elapsed=time.monotonic()-start
        print(f'{count} workers, {elapsed:.2f} seconds, {50/elapsed:.2f} jobs/sec')
    finally:
        for name in paused:send(Op='toggle',Name=name)
