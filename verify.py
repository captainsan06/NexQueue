import tempfile,subprocess,sys,time,json,urllib.request,zipfile,io
url='http://127.0.0.1:8080'
def state():
    return json.load(urllib.request.urlopen(url+"/jobs"))
def send(**k):
    r=urllib.request.urlopen(urllib.request.Request(url+"/jobs",json.dumps(k).encode(),{"Content-Type":"application/json"}))
    return int(r.read())
def wait(i,status):
    for _ in range(250):
        j=state()['Jobs'][i-1]
        if j['State']==status:return j
        time.sleep(.1)
    raise Exception(j)
if __name__=="__main__":
    from playwright.sync_api import sync_playwright
    with tempfile.TemporaryDirectory() as d:
        p=subprocess.Popen([sys.argv[1]],cwd=d)
        try:
            time.sleep(.8)
            print(state(),flush=True)
            assert len(state()['Nodes'])==3
            i=send(Kind='Retry demo',Count=1)
            send(Op='stop',Name=wait(i,'Running')['Worker'])
            with sync_playwright() as a:
                b=a.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox'])
                t=b.new_page()
                t.on('pageerror',lambda e:print(e))
                t.goto(url)
                t.get_by_text('New job',exact=False).first.click(timeout=4000)
                t.get_by_role('button',name='Submit jobs').click(timeout=4000)
                t.get_by_text('#31',exact=True).wait_for(timeout=5000)
                b.close()
            wait(31,'Done')
            for k in ['CSV','ZIP','Matrix']:
                x=send(Kind=k,Count=1,Input='x,y\n1,3\n3,7')
                wait(x,'Done')
                data=urllib.request.urlopen(url+'/result/'+str(x)).read()
                if k=='ZIP': assert zipfile.ZipFile(io.BytesIO(data)).read('input.txt')==b'x,y\n1,3\n3,7'
                if k=='CSV': assert b'mean 5' in data
                if k=='Matrix':assert len(data.splitlines())==360
            print(wait(i,'Done'),flush=True)
            assert wait(i,'Done')['Attempt']==2
            print('PASS')
        finally:p.terminate();p.wait()
