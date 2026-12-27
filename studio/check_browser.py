"""Integration test only. Intercepts cloud transport in an isolated subprocess. No network API key."""
from playwright.sync_api import sync_playwright
import time, subprocess, os
script = """
globalThis.fetch=async(url,options)=>{
 if (url!=='https://api.deepseek.com/chat/completions')throw Error()
 const {messages}=JSON.parse(options.body)
 const text=messages.some(m=>m.role==='assistant')?'可以，接着说。':'你好，我是 LifeOS 个人助手。今天有什么安排？'
 return new Response('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n')
}
await import('./server.mjs')
"""
with subprocess.Popen(['node','--input-type=module','-e',script],env={**os.environ,'DEEPSEEK_API_KEY':'test-only'},stdout=subprocess.PIPE,text=True) as service:
    try:
        print(service.stdout.readline())
        line=service.stdout.readline()
        print(line)
        assert '配音已就绪' in line
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome',headless=True)
            page = browser.new_page(viewport={'width':1280,'height':720})
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('response',lambda r:print(r.status,r.url.split('/')[-1],flush=True))
            page.goto('http://127.0.0.1:4319/')
            page.set_viewport_size({'width':405,'height':720})
            for q in ['你好','再说一句']:
                page.fill('input',q)
                start=time.time()
                page.press('input','Enter')
                page.wait_for_selector('#caption span',timeout=15000)
                print('caption',page.inner_text('#caption'),time.time()-start,flush=True)
                for _ in range(100):
                    if page.evaluate('window.lifeosLevel()')>0.02: break
                    page.wait_for_timeout(30)
                else: raise AssertionError('No sound')
                print('sound',time.time()-start,flush=True)
                page.wait_for_selector('body[data-phase=idle]',timeout=30000)
            assert not errors,errors
            browser.close()
    finally:
        service.terminate()
