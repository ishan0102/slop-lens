import os, concurrent.futures, hashlib, http.client, importlib.util, json, pathlib, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
spec=importlib.util.spec_from_file_location('relay',pathlib.Path(__file__).resolve().parents[1]/os.environ.get('SLOP_RELAY_SOURCE','relay')/'server.py');R=importlib.util.module_from_spec(spec);spec.loader.exec_module(R)
TEXT=('Synthetic café 🦊 punctuation — “notes”. '*20).strip()
URL='https://example.org/public-synthetic-article';PAGE=hashlib.sha256(URL.encode()).hexdigest();EXT='a'*32
class Tests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.folder=pathlib.Path(self.temp.name);self.config=self.folder/'config.json';self.state=self.folder/'budget.json'
  self.c={'enabled':True,'mode':'stub','model':'pangram-4.1','extensionId':EXT,'publicURLs':[URL],'unitCostCents':50,'retentionReviewed':True,'billingReviewed':True,'termsReviewed':True,'dailyLimitCents':100,'totalLimitCents':100,'dailyRequestLimit':2,'totalRequestLimit':2};self.save()
  self.relay=R.Relay(self.config,self.state,'x'*40)
  self.body={'text':TEXT,'pageId':PAGE,'consent':True}
 def save(self):self.config.write_text(json.dumps(self.c))
 def tearDown(self):self.temp.cleanup()
 def test_stub_and_memory_cache(self):
  self.assertEqual(self.relay.detect(self.body)['source'],'stub');self.relay.detect(self.body)
  self.assertEqual(json.loads(self.state.read_text())['totalRequests'],1)
  self.assertNotIn('Synthetic',self.state.read_text());self.assertNotIn('example.org',self.state.read_text())
 def test_consent_allowlist_limits_and_kill_switch(self):
  for b in [dict(self.body,consent=False),dict(self.body,pageId='bad'),dict(self.body,text='short'),dict(self.body,text='word '*1001),dict(self.body,url=URL)]:
   with self.assertRaises(R.Refusal):self.relay.detect(b)
  self.assertFalse(self.state.exists());self.c['enabled']=False;self.save()
  with self.assertRaises(R.Refusal):self.relay.detect(self.body)
 def test_live_requirements(self):
  self.c['mode']='live';self.save()
  with self.assertRaises(R.Refusal):self.relay.detect(self.body)
  self.relay.api_key='synthetic-test-key';self.c['retentionReviewed']=False;self.save()
  with self.assertRaises(R.Refusal):self.relay.detect(self.body)
 def test_budget_persists_failed_calls_and_restart(self):
  self.c['mode']='live';self.save();calls=[]
  def fail(t):calls.append(1);raise R.Refusal('stub failure')
  for i in range(3):
   relay=R.Relay(self.config,self.state,'x'*40,'fake-key',fail)
   with self.assertRaises(R.Refusal):relay.detect(dict(self.body,text=TEXT+str(i)))
  self.assertEqual(len(calls),2);self.assertEqual(json.loads(self.state.read_text())['totalCents'],100)
 def test_concurrency_cannot_overspend(self):
  self.c['mode']='live';self.save();calls=[]
  def provider(t):calls.append(1);return {'text':t,'windows':[]}
  self.relay=R.Relay(self.config,self.state,'x'*40,'fake-key',provider)
  def run(i):
   try:self.relay.detect(dict(self.body,text=TEXT+str(i)));return True
   except R.Refusal:return False
  with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:out=list(pool.map(run,range(8)))
  self.assertEqual(sum(out),2);self.assertEqual(len(calls),2)
 def test_corrupt_ledger_fails_closed(self):
  self.state.write_text('bad')
  with self.assertRaises(R.Refusal):self.relay.detect(self.body)
 def test_real_http_relay_auth_origin_and_stub(self):
  server=ThreadingHTTPServer(('127.0.0.1',0),R.handler(self.relay));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
  def send(origin='chrome-extension://'+EXT,token='x'*40):
   conn=http.client.HTTPConnection('127.0.0.1',server.server_port);conn.request('POST','/scan',json.dumps(self.body),{'Content-Type':'application/json','Origin':origin,'Authorization':'Bearer '+token});r=conn.getresponse();out=(r.status,json.loads(r.read()));conn.close();return out
  try:
   self.assertEqual(send(origin='https://evil.example')[0],403);self.assertEqual(send(token='wrong')[0],403)
   status,result=send();self.assertEqual(status,200);self.assertEqual(result['source'],'stub');self.assertEqual(result['text'],TEXT)
  finally:server.shutdown();server.server_close()
 def test_toolbar_authorization_expires_and_supports_authorized_reading_pages(self):
  url='https://example.org/new-public-article?utm_source=test'
  self.relay.authorize({'url':url,'consent':True})
  page=hashlib.sha256(b'https://example.org/new-public-article').hexdigest()
  self.assertEqual(self.relay.detect(dict(self.body,pageId=page))['source'],'stub')
  self.relay.authorized[page]=0
  with self.assertRaises(R.Refusal):self.relay.detect(dict(self.body,pageId=page))
  for url in ['https://x.com/messages','https://mail.google.com/mail/u/0/#inbox/thread','http://localhost:3001/world']:
   self.assertTrue(self.relay.authorize({'url':url,'consent':True})['authorized'])
  for url in ['chrome://extensions/','file:///tmp/text','https://user:pw@example.org/']:
   with self.assertRaises(R.Refusal):self.relay.authorize({'url':url,'consent':True})
 def test_pairing_requires_exact_extension_origin_and_host(self):
  server=ThreadingHTTPServer(('127.0.0.1',0),R.handler(self.relay));threading.Thread(target=server.serve_forever,daemon=True).start()
  def send(origin,host=None):
   conn=http.client.HTTPConnection('127.0.0.1',server.server_port);headers={'Content-Type':'application/json','Origin':origin}
   if host:headers['Host']=host
   conn.request('POST','/connect','{}',headers);r=conn.getresponse();out=(r.status,json.loads(r.read()));conn.close();return out
  try:
   self.assertEqual(send('https://evil.example')[0],403)
   self.assertEqual(send('chrome-extension://'+'b'*32)[0],403)
   self.assertEqual(send('chrome-extension://'+EXT,'evil.example')[0],403)
   status,result=send('chrome-extension://'+EXT);self.assertEqual(status,200);self.assertEqual(result['token'],'x'*40);self.assertNotIn('api_key',result)
  finally:server.shutdown();server.server_close()
 def test_short_post_price_rounding_and_cache(self):
  self.c.update(mode='live',pricePer100WordsCents=5,dailyLimitCents=5,totalLimitCents=5);self.save()
  self.relay=R.Relay(self.config,self.state,'x'*40,'fake',lambda t:{'text':t,'windows':[]})
  post=dict(self.body,text='word '*50);self.relay.detect(post)
  self.assertEqual(json.loads(self.state.read_text())['totalCents'],5)
  self.assertTrue(self.relay.detect(post)['cacheHit'])
  with self.assertRaises(R.Refusal):self.relay.detect(dict(self.body,text='another '*50))
 def test_async_pangram_contract_against_local_http_stub(self):
  seen=[]
  class Upstream(BaseHTTPRequestHandler):
   def log_message(self,*args):pass
   def do_POST(self):
    body=json.loads(self.rfile.read(int(self.headers['Content-Length'])));seen.append((self.path,body,self.headers.get('x-api-key')))
    self.send_response(200);self.end_headers();self.wfile.write(b'{"task_id":"synthetic-task"}')
   def do_GET(self):
    seen.append(self.path);self.send_response(200);self.end_headers();
    if self.path=='/models':self.wfile.write(b'{"models":["pangram-4.1"]}');return
    self.wfile.write(json.dumps({'stage':'STAGE_SUCCESS','text':TEXT,'windows':[],'version':'stub-contract','dashboard_link':'must-not-escape'}).encode())
  server=ThreadingHTTPServer(('127.0.0.1',0),Upstream);threading.Thread(target=server.serve_forever,daemon=True).start();old=R.UPSTREAM;R.UPSTREAM='http://127.0.0.1:'+str(server.server_port)+'/task'
  try:
   self.c['mode']='live';self.save();self.relay.api_key='fake-key';result=self.relay.detect(self.body)
   self.assertEqual(seen[0],'/models');self.assertEqual(seen[1],('/task',{'text':TEXT,'model':'pangram-4.1','public_dashboard_link':False},'fake-key'));self.assertEqual(seen[2],'/task/synthetic-task');self.assertNotIn('dashboard_link',result);self.assertEqual(result['source'],'live')
  finally:R.UPSTREAM=old;server.shutdown();server.server_close()
if __name__=='__main__':unittest.main(verbosity=2)
