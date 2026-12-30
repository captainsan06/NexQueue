"""Check healthy worker count, priority, retry, cancellation and output."""
import sys
from verify import send, state, wait
from urllib.request import urlopen

nodes = state()['Nodes']
assert len(nodes) >= int(sys.argv[1] if len(sys.argv)>1 else 3)
for name in nodes:
    send(Op='toggle', Name=name)
try:
    low = send(Kind='CSV', Count=1, Priority=0, Input='a\n1\n5')
    high = send(Kind='Matrix', Count=1, Priority=2)
    later = send(Kind='ZIP', Count=1, Delay=60)
    send(Op='cancel', ID=later)
    wait(later, 'Cancelled')
    import time
    time.sleep(0.6)
finally:
    for name in nodes:
        send(Op='toggle', Name=name)
assert wait(high,'Done')['Start'] <= wait(low,'Done')['Start']
assert b'mean 3' in urlopen('http://127.0.0.1:8080/result/'+str(low)).read()
assert wait(send(Kind='Retry demo',Count=1),'Done')['Attempt']==2
print('Passed',len(nodes),'workers')
