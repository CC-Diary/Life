"""Test the waveform, silence detection and local ASR, intercepting /ask before any cloud call."""
import tempfile, wave, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
    path = Path(folder) / "sample.wav"
    with wave.open("../voices/friday/preview.wav", "rb") as src, wave.open(str(path), "wb") as dst:
        dst.setparams(src.getparams())
        dst.writeframes(src.readframes(src.getnframes()))
        dst.writeframes(bytes(3 * src.getframerate() * src.getsampwidth() * src.getnchannels()))
    browser = pw.chromium.launch(channel="chrome", headless=True, args=[
        "--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream",
        "--use-file-for-fake-audio-capture="+str(path)])
    page = browser.new_page(viewport={"width":405,"height":720})
    errors=[]
    questions=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('response',lambda r:print(r.status,r.url.split('/')[-1],flush=True))
    def intercept(route):
        questions.append(route.request.post_data_json['question'])
        route.fulfill(status=200,body='{"type":"done"}\n')
    page.route('**/ask',intercept)
    page.goto(sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:4319/')
    page.click('#mic')
    page.wait_for_timeout(550)
    print('status',page.inner_text('h1'),errors,flush=True)
    page.keyboard.press('Escape')
    assert page.get_attribute('#mic','aria-pressed')=='false' and not questions
    page.keyboard.press('t')
    for _ in range(65):
        page.wait_for_timeout(250)
        if questions:break
    print(questions,errors,page.inner_text('h1'))
    assert not errors and len(questions)==1 and '星期五' in questions[0]
    assert page.get_attribute('#mic','aria-pressed')=='false'
    browser.close()
