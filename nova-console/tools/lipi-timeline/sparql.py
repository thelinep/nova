import json,subprocess,time
def run(q,tries=3):
    open('_q.rq','w').write(q)
    for i in range(tries):
        p=subprocess.run(['curl','-s','-w','\n%{http_code}','--max-time','80','-H','Accept: application/sparql-results+json','-A','LipiOS-timeline/0.1 (research script)','--data-urlencode','query@_q.rq','https://query.wikidata.org/sparql'],capture_output=True,text=True).stdout
        body,code=p.rsplit('\n',1)
        if code=='200': return json.loads(body)['results']['bindings']
        print('http',code,body[-200:].replace('\n',' ')[:200]); time.sleep(10)
    return []
