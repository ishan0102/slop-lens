import os
import sys,pathlib,json,threading,time
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/os.environ.get('SLOP_RELAY_SOURCE','relay')))
from server import Relay,handler,ThreadingHTTPServer
folder=pathlib.Path(sys.argv[1]);folder.mkdir(exist_ok=True)
config={'enabled':True,'mode':'stub','extensionId':sys.argv[2],'publicURLs':['https://example.org/public-synthetic-article'],'unitCostCents':0,'dailyLimitCents':0,'totalLimitCents':0,'dailyRequestLimit':100,'totalRequestLimit':100}
(folder/'config.json').write_text(json.dumps(config))
relay=Relay(folder/'config.json',folder/'budget.json','synthetic-relay-token-only-no-secrets-123456')
# Test-only synthetic-text audit; production relay never logs text.
audit=[]
original_detect=relay.detect
def audit_detect(body):
 result=original_detect(body)
 if body.get('text','').startswith('Word-joiner synthetic'):
  text=body['text'].replace('\u2060','').replace('\ufe0f','')
  first=text.split('\n\n')[0]
  result=dict(result,text=text,windows=[{'text':first,'start_index':0,'end_index':len(first),'label':'AI-Generated','class_probabilities':[0.01,0.02,0.97]}])
 if body.get('text','').startswith('Offset mismatch synthetic'):
  result=dict(result,windows=[dict(result['windows'][0],start_index=1)])
 audit.append(body.get('text',''));(folder/'synthetic-text-audit.json').write_text(json.dumps(audit))
 if body.get('text','').startswith('Delayed synthetic'):
  (folder/'delayed-request-started').write_text('synthetic only')
  time.sleep(1.8)
 return result
relay.detect=audit_detect
Base=handler(relay)
class TestHandler(Base):
 def send(self,status,data,origin=None):
  print('STUB STATUS',status,'ORIGIN',self.headers.get('Origin'),'HOST',self.headers.get('Host'),'ERROR',data.get('error','none'),flush=True)
  super().send(status,data,origin)
server=ThreadingHTTPServer(('127.0.0.1',int(os.environ.get('SLOP_TEST_PORT','18765'))),TestHandler)
print('READY',flush=True)
server.serve_forever()
