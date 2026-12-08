#!/usr/bin/env python3
"""Local-only, owner-operated Pangram relay. Standard library; no content logging."""
import argparse, datetime, getpass, hashlib, hmac, json, os, pathlib, re, secrets, threading, time
import urllib.request, urllib.error, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

UPSTREAM = 'https://text.external-api.pangram.com/task'
class Refusal(Exception): pass

def reading_url(raw):
    try:
        u=urllib.parse.urlsplit(raw);h=(u.hostname or '').lower();port=u.port
        if u.scheme not in ('http','https') or not h or u.username or u.password:raise Refusal('Unsupported page URL.')
        host='['+h+']' if ':' in h else h
        if port and port!=({'http':80,'https':443}[u.scheme]):host+=':'+str(port)
        return urllib.parse.urlunsplit((u.scheme,host,u.path or '/','',u.fragment))
    except (ValueError,TypeError):raise Refusal('Unsupported page URL.')

class Relay:
    def __init__(self, config_path, state_path, token, api_key=None, provider=None, task_observer=None):
        self.config_path=pathlib.Path(config_path); self.state_path=pathlib.Path(state_path)
        self.task_observer=task_observer; self.token=token; self.api_key=api_key; self.provider=provider; self.lock=threading.Lock(); self.cache={}; self.authorized={}
    def authorize(self,body):
        if set(body)!={'url','consent'} or body.get('consent') is not True:raise Refusal('Toolbar consent required.')
        url=reading_url(body.get('url',''))
        with self.lock:
            self.authorized={k:v for k,v in self.authorized.items() if v>time.monotonic()}
            self.authorized[hashlib.sha256(url.encode()).hexdigest()]=time.monotonic()+300
        return {'authorized':True}
    def config(self):
        try: return json.loads(self.config_path.read_text())
        except Exception: raise Refusal('Relay configuration is unavailable.')
    def reserve(self,c,word_count=1000):
        if not c.get('enabled'): raise Refusal('Relay kill switch is off.')
        if c.get('mode') not in ('stub','live'): raise Refusal('Invalid relay mode.')
        if c['mode']=='live':
            if not self.api_key: raise Refusal('Pangram credentials are missing.')
            if not all(c.get(x) is True for x in ['retentionReviewed','billingReviewed','termsReviewed']): raise Refusal('Owner must verify API retention, billing, and terms before live use.')
        cost=c.get('unitCostCents') if c['mode']=='live' else 0
        if type(cost) is not int or cost<0 or (c['mode']=='live' and cost<1): raise Refusal('Set a verified upper bound for one billed 1,000-word unit in cents.')
        if c.get('pricePer100WordsCents') is not None:
            if type(c['pricePer100WordsCents']) is not int or c['pricePer100WordsCents']<1:raise Refusal('Invalid per-word spending bound.')
            priced=((word_count+99)//100)*c['pricePer100WordsCents']
            if c['mode']=='live' and priced>cost:raise Refusal('Per-request spending bound is below the configured word price.')
            cost=priced if c['mode']=='live' else 0
        for k in ['dailyLimitCents','totalLimitCents','dailyRequestLimit','totalRequestLimit']:
            if type(c.get(k)) is not int or c[k]<0: raise Refusal('Invalid hard limit.')
        today=datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d')
        if self.state_path.exists():
            try: state=json.loads(self.state_path.read_text())
            except Exception: raise Refusal('Budget ledger is unreadable. Refusing to reset it.')
        else: state={'day':today,'dailyCents':0,'totalCents':0,'dailyRequests':0,'totalRequests':0}
        if any(type(state.get(k)) is not int or state[k]<0 for k in ['dailyCents','totalCents','dailyRequests','totalRequests']): raise Refusal('Budget ledger is invalid.')
        if state['day']!=today: state.update(day=today,dailyCents=0,dailyRequests=0)
        if state['dailyCents']+cost>c['dailyLimitCents'] or state['totalCents']+cost>c['totalLimitCents'] or state['dailyRequests']+1>c['dailyRequestLimit'] or state['totalRequests']+1>c['totalRequestLimit']: raise Refusal('Local spending or request limit reached.')
        for k in ['dailyCents','totalCents']:state[k]+=cost
        for k in ['dailyRequests','totalRequests']:state[k]+=1
        temp=self.state_path.with_suffix('.tmp')
        with open(temp,'w') as f:
            os.chmod(temp,0o600);json.dump(state,f);f.flush();os.fsync(f.fileno())
        os.replace(temp,self.state_path)
    def detect(self,body):
        # Serialize requests: budget reservation is persisted BEFORE the paid call.
        with self.lock:
            c=self.config()
            if not c.get('enabled'): raise Refusal('Relay kill switch is off.')
            if set(body)!={'text','pageId','consent'} or body.get('consent') is not True: raise Refusal('Explicit consent and a page identifier are required.')
            allowed={hashlib.sha256(reading_url(u).encode()).hexdigest() for u in c.get('publicURLs',[])}
            if body.get('pageId') not in allowed and self.authorized.get(body.get('pageId'),0)<=time.monotonic(): raise Refusal('This page is not authorized by an active toolbar session.')
            text=body.get('text')
            if not isinstance(text,str) or not 50<=len(text.split())<=1000 or len(text)>30000: raise Refusal('Text is outside scan limits.')
            digest=hashlib.sha256((c.get('mode','')+'\0'+text).encode()).hexdigest()
            if digest in self.cache:return dict(self.cache[digest],cacheHit=True)
            self.reserve(c,len(text.split()))
            if c['mode']=='stub':
                first=text.split('\n\n')[0]
                result={'text':text,'version':'local-stub-4.1','source':'stub','windows':[{'text':first,'start_index':0,'end_index':len(first),'label':'AI-Generated','class_probabilities':[0.01,0.02,0.97]}]}
            else:
                result=(self.provider or self.pangram)(text)
                if not isinstance(result,dict) or not isinstance(result.get('text'),str) or not isinstance(result.get('windows'),list): raise Refusal('Pangram response was incompatible. No highlights drawn.')
                # Drop task metadata, provider dashboard links, and unrelated response data.
                result={k:result[k] for k in ['text','windows','version'] if k in result};result['source']='live'
            self.cache[digest]=result
            if len(self.cache)>100:self.cache.pop(next(iter(self.cache)))
            return result
    def pangram(self,text):
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self,*args,**kwargs): return None
        opener=urllib.request.build_opener(NoRedirect)
        deadline=time.monotonic()+22
        def request(url,data=None):
            req=urllib.request.Request(url,data=data,headers={'x-api-key':self.api_key,'Content-Type':'application/json'})
            try:
                with opener.open(req,timeout=max(.1,min(8,deadline-time.monotonic()))) as r:
                    raw=r.read(2_000_001)
                    if len(raw)>2_000_000:raise Refusal('Pangram response exceeded size limit.')
                    return json.loads(raw)
            except urllib.error.HTTPError as e: raise Refusal('Pangram request failed (HTTP %d). Reservation retained; no automatic retry.'%e.code)
            except (TimeoutError,urllib.error.URLError): raise Refusal('Pangram request timed out. Reservation retained; no automatic retry.')
        catalog=request(UPSTREAM.rsplit('/',1)[0]+'/models').get('models',[])
        model=self.config().get('model')
        if not isinstance(model,str) or model not in catalog:raise Refusal('Configured model is not available to this API key.')
        created=request(UPSTREAM,json.dumps({'text':text,'model':model,'public_dashboard_link':False}).encode())
        task_id=created.get('task_id')
        if not isinstance(task_id,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,160}',task_id):raise Refusal('Invalid Pangram task identifier.')
        if self.task_observer:self.task_observer(task_id)
        while time.monotonic()<deadline:
            result=request(UPSTREAM+'/'+task_id)
            if result.get('stage')=='STAGE_SUCCESS':return result
            if result.get('stage')=='STAGE_FAILED':raise Refusal('Pangram could not analyze this text. Reservation retained.')
            time.sleep(.7)
        raise Refusal('Pangram did not finish in time. Reservation retained; no automatic resubmission.')

def handler(relay):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def setup(self):super().setup();self.connection.settimeout(5)
        def send(self,status,data,origin=None):
            payload=json.dumps(data).encode();self.send_response(status)
            self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(payload)))
            if origin:self.send_header('Access-Control-Allow-Origin',origin);self.send_header('Vary','Origin')
            self.end_headers();self.wfile.write(payload)
        def origin(self):
            c=relay.config();extension=c.get('extensionId','')
            if not re.fullmatch('[a-p]{32}',extension):raise Refusal('Configure the extension ID first.')
            expected='chrome-extension://'+extension
            if self.headers.get('Origin')!=expected or self.headers.get('Host')!='127.0.0.1:'+str(self.server.server_port):raise Refusal('Untrusted request origin or host.')
            return expected
        def do_OPTIONS(self):
            try:origin=self.origin()
            except Refusal as e:self.send(403,{'error':str(e)});return
            self.send_response(204);self.send_header('Access-Control-Allow-Origin',origin);self.send_header('Access-Control-Allow-Methods','POST');self.send_header('Access-Control-Allow-Headers','Content-Type, Authorization');self.send_header('Access-Control-Allow-Private-Network','true');self.end_headers()
        def do_POST(self):
            origin=None
            try:
                origin=self.origin()
                if self.path not in ('/scan','/connect','/authorize'):raise Refusal('Unknown endpoint.')
                if self.path!='/connect' and not hmac.compare_digest(self.headers.get('Authorization',''),'Bearer '+relay.token):raise Refusal('Relay authentication failed.')
                if self.headers.get('Content-Type')!='application/json':raise Refusal('JSON body required.')
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=150000:raise Refusal('Request size exceeds limit.')
                body=json.loads(self.rfile.read(size))
                if not isinstance(body,dict):raise Refusal('JSON object required.')
                if self.path=='/connect':
                    c=relay.config()
                    if body or not c.get('enabled'):raise Refusal('Local Pangram connection is disabled.')
                    if c.get('mode')=='live' and not relay.api_key:raise Refusal('Pangram key is missing.')
                    self.send(200,{'token':relay.token,'dailyLimitCents':c.get('dailyLimitCents',0),'totalLimitCents':c.get('totalLimitCents',0)},origin)
                elif self.path=='/authorize':self.send(200,relay.authorize(body),origin)
                else:self.send(200,relay.detect(body),origin)
            except Refusal as e:self.send(403,{'error':str(e)},origin)
            except Exception:self.send(400,{'error':'Relay request failed; no automatic retry.'},origin)
        def do_GET(self):self.send(405,{'error':'POST only.'})
    return Handler

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--config',default=str(pathlib.Path(__file__).with_name('config.local.json')));parser.add_argument('--key-file',help='Owner-only local file containing the API key; otherwise prompt securely');args=parser.parse_args()
    folder=pathlib.Path(args.config).resolve().parent
    if not pathlib.Path(args.config).exists():raise SystemExit('Copy config.example.json to config.local.json and review it first.')
    c=json.loads(pathlib.Path(args.config).read_text())
    tokenfile=folder/'relay-token.txt'
    if not tokenfile.exists():
        fd=os.open(tokenfile,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w') as f:f.write(secrets.token_urlsafe(32))
    api_key=None
    if c.get('mode')=='live':
        if args.key_file:
            key_path=pathlib.Path(args.key_file)
            if key_path.stat().st_mode & 0o077:raise SystemExit('API key file must be owner-only (chmod 600).')
            api_key=key_path.read_text().strip()
        else:api_key=getpass.getpass('Pangram API key (hidden; memory only): ')
    relay=Relay(args.config,folder/('budget-live.json' if c.get('mode')=='live' else 'budget-stub.json'),tokenfile.read_text().strip(),api_key)
    # Only one relay process may share a budget ledger.
    import fcntl
    lockfile=open(folder/'relay.lock','a');os.chmod(folder/'relay.lock',0o600)
    try:fcntl.flock(lockfile,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:raise SystemExit('Another relay already owns this budget ledger.')
    server=ThreadingHTTPServer(('127.0.0.1',18765),handler(relay));server.daemon_threads=True
    print('Slop Lens relay on 127.0.0.1:18765 ('+c.get('mode','disabled')+'). No content logging. Ctrl-C stops it.')
    print('Only the configured Chrome extension may connect. Toolbar clicks authorize public pages for five minutes.')
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()
if __name__=='__main__':main()
