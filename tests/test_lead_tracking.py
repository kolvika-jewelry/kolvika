"""Synthetic receiver tests: no production data, credentials or network."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

SPEC=importlib.util.spec_from_file_location('tracking_receiver',Path(__file__).resolve().parents[1]/'integrations/server/lead_service.py')
r=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(r)
REQUEST='11111111-2222-4333-8444-555555555555'
def payload(**extra):
 return {'request_id':REQUEST,'phone':'+70000000000','name':'LOCAL SYNTHETIC','page':'https://kolvika-jewelry.github.io/kolvika/repair/','landing':'Ремонт украшений','ym_client_id':'12345678901234567890','utm':{'utm_source':'yandex','utm_campaign':'LOCAL'},**extra}

def handler(origin='https://kolvika-jewelry.github.io',method='POST',headers='content-type'):
 h=object.__new__(r.LeadHandler);h.path='/api/leads';h.headers={'Origin':origin,'Access-Control-Request-Method':method,'Access-Control-Request-Headers':headers};h.wfile=io.BytesIO();h.send_response=Mock();h.send_header=Mock();h.end_headers=Mock()
 return h

def response_headers(h):return dict(call.args for call in h.send_header.call_args_list)

class TrackingTests(unittest.TestCase):
 def setUp(self):
  self.env=patch.dict(os.environ,{'AMOCRM_ACCOUNT_URL':'https://kolvika.amocrm.ru'},clear=True);self.env.start();self.addCleanup(self.env.stop)
  self.block=patch.object(r,'urlopen',side_effect=AssertionError('Network blocked'));self.block.start();self.addCleanup(self.block.stop)
 def test_real_strings_survive_normalization_mapping_and_note(self):
  lead=r.normalize_lead(payload(yclid='900719925474099312345',ym_counter='112938684'))
  self.assertEqual(lead['yclid'],'900719925474099312345')
  fields={f['field_id']:f['values'][0]['value'] for f in r.configured_lead_fields(lead)}
  self.assertEqual(fields,{2839145:'12345678901234567890',2839147:'112938684',2839151:'900719925474099312345'})
  self.assertIn('YCLID: 900719925474099312345',r.lead_note(lead));self.assertIn('Счётчик Метрики: 112938684',r.lead_note(lead))
 def test_create_request_preserves_tracking_and_landing_tags(self):
  lead=r.normalize_lead(payload(yclid='REALCLICK',ym_counter='112938684'))
  with patch.object(r,'find_existing_contact_id',return_value=999),patch.object(r,'api_request',return_value=[{'id':123}]) as api:
   self.assertEqual(r.create_amo_lead(lead),123)
  data=api.call_args.args[2][0]
  self.assertEqual({f['field_id']:f['values'][0]['value'] for f in data['custom_fields_values']}[2839151],'REALCLICK')
  self.assertEqual(data['_embedded']['tags'],[{'name':'Jewerly'},{'name':'repair'}])
 def test_explicit_overrides_and_other_account_are_preserved(self):
  lead=r.normalize_lead(payload(yclid='REALCLICK',ym_counter='112938684'))
  os.environ['AMOCRM_LEAD_FIELD_IDS_JSON']='{"yclid":123,"ym_counter":456,"utm_source":789}'
  fields={f['field_id']:f['values'][0]['value'] for f in r.configured_lead_fields(lead)}
  self.assertEqual(fields[123],'REALCLICK');self.assertEqual(fields[456],'112938684');self.assertEqual(fields[789],'yandex')
  os.environ['AMOCRM_ACCOUNT_URL']='https://other.amocrm.ru';os.environ.pop('AMOCRM_LEAD_FIELD_IDS_JSON')
  self.assertEqual(r.configured_lead_fields(lead),[])
 def test_invalid_optional_tracking_never_blocks_the_lead_or_creates_fake_ids(self):
  for value in [None,'',123,1.23,'a b','x'*257,'<script>','x\ny']:
   with self.subTest(value=value):
    lead=r.normalize_lead(payload(yclid=value,ym_counter='999'))
    self.assertNotIn('yclid',lead);self.assertNotIn('ym_counter',lead)
 def test_legacy_payloads_do_not_gain_keys_or_change_normalization(self):
  lead=r.normalize_lead(payload());self.assertNotIn('yclid',lead);self.assertNotIn('ym_counter',lead)
  self.assertIn('ClientID',r.lead_note(lead));self.assertNotIn('YCLID:',r.lead_note(lead))
  self.assertEqual(r.normalize_lead(payload(ym_client_id=12345))['ym_client_id'],'12345')
 def test_no_fabricated_user_or_purchase_id(self):
  lead=r.normalize_lead(payload(user_id='FAKE',purchase_id='FAKE'))
  self.assertNotIn('user_id',lead);self.assertNotIn('purchase_id',lead)

class CorsTests(unittest.TestCase):
 def setUp(self):
  for name in ['connect_db','store_lead','urlopen']:
   p=patch.object(r,name,side_effect=AssertionError('External IO blocked'));p.start();self.addCleanup(p.stop)
 def test_exact_origins_are_allowed_without_wildcard_or_credentials(self):
  for origin in r.ALLOWED_LEAD_ORIGINS:
   h=handler(origin);r.LeadHandler.do_OPTIONS(h);h.send_response.assert_called_once_with(204)
   hs=response_headers(h);self.assertEqual(hs['Access-Control-Allow-Origin'],origin);self.assertEqual(hs['Access-Control-Allow-Methods'],'POST');self.assertNotIn('Access-Control-Allow-Credentials',hs)
 def test_wrong_origin_method_or_headers_are_denied_before_any_storage(self):
  for origin,method,heads in [('https://evil.test','POST','content-type'),('null','POST','content-type'),('https://kolvika-jewelry.github.io.evil.test','POST','content-type'),('http://kolvika-jewelry.github.io','POST','content-type'),('','POST','content-type'),('https://kolvika-jewelry.github.io','DELETE','content-type'),('https://kolvika-jewelry.github.io','POST','authorization')]:
   with self.subTest(origin=origin,method=method):
    h=handler(origin,method,heads);r.LeadHandler.do_OPTIONS(h);h.send_response.assert_called_once_with(403)
    if origin not in r.ALLOWED_LEAD_ORIGINS:self.assertNotIn('Access-Control-Allow-Origin',response_headers(h))
 def test_cors_does_not_expose_health_or_oauth(self):
  h=handler();h.path='/api/amocrm/callback';r.LeadHandler.do_OPTIONS(h);h.send_response.assert_called_once_with(404);self.assertNotIn('Access-Control-Allow-Origin',response_headers(h))
 def test_same_origin_non_browser_requests_keep_original_host_guard(self):
  h=SimpleNamespace(headers={'Host':'custom.kolvika.jewelry','X-Forwarded-Proto':'https'})
  self.assertTrue(r.request_origin_allowed(h));h.headers['Host']='evil.test';self.assertFalse(r.request_origin_allowed(h))
 def test_post_json_sends_cors_and_passes_complete_tracking_to_queue(self):
  raw=json.dumps(payload(yclid='REALCLICK',ym_counter='112938684')).encode();h=handler();h.headers.update({'Content-Type':'application/json','Content-Length':str(len(raw))});h.rfile=io.BytesIO(raw)
  with patch.object(r,'rate_limited',return_value=False),patch.object(r,'store_lead',return_value=(True,False)) as store:
   r.LeadHandler.do_POST(h)
  h.send_response.assert_called_once_with(202);self.assertEqual(store.call_args.args[0]['yclid'],'REALCLICK');self.assertEqual(response_headers(h)['Access-Control-Allow-Origin'],'https://kolvika-jewelry.github.io')
  self.assertEqual(json.loads(h.wfile.getvalue())['request_id'],REQUEST)
 def test_errors_are_readable_only_by_allowed_form_origins(self):
  h=handler();h.send_json(409,{'error':'request_id_conflict'});self.assertIn('Access-Control-Allow-Origin',response_headers(h))
  h=handler('https://evil.test');h.send_json(403,{'error':'origin_not_allowed'});self.assertNotIn('Access-Control-Allow-Origin',response_headers(h))

class PreservationTests(unittest.TestCase):
 def test_schema_upgrade_preserves_old_rows_retry_hash_and_new_tracking_without_duplicates(self):
  with TemporaryDirectory(prefix='kolvika-synthetic-sqlite-') as folder,patch.dict(os.environ,{'LEADS_DB_PATH':str(Path(folder)/'leads.sqlite3')},clear=True):
   r.init_db();legacy=r.normalize_lead(payload());legacy['received_at']='2026-01-01T00:00:00Z'
   canonical=json.dumps({k:v for k,v in legacy.items() if k!='received_at'},ensure_ascii=False,sort_keys=True,separators=(',',':'));digest=hashlib.sha256(canonical.encode()).hexdigest()
   encoded=json.dumps(legacy,ensure_ascii=False,sort_keys=True,separators=(',',':'))
   with r.connect_db() as conn:conn.execute('INSERT INTO leads(request_id,received_at,payload_json,payload_hash) VALUES(?,?,?,?)',(REQUEST,legacy['received_at'],encoded,digest))
   r.init_db();self.assertEqual(r.store_lead(r.normalize_lead(payload())),(True,True))
   newer=r.normalize_lead(payload(request_id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',yclid='REALCLICK',ym_counter='112938684'))
   self.assertEqual(r.store_lead(newer),(True,False));self.assertEqual(r.store_lead(newer),(True,True))
   changed={**newer,'yclid':'OTHER'};self.assertEqual(r.store_lead(changed),(False,False))
   with r.connect_db() as conn:
    old=conn.execute('SELECT * FROM leads WHERE request_id=?',(REQUEST,)).fetchone();count=conn.execute('SELECT COUNT(*) FROM leads').fetchone()[0]
   self.assertEqual(count,2);self.assertEqual(old['payload_json'],encoded);self.assertEqual(old['payload_hash'],digest);self.assertEqual(old['received_at'],'2026-01-01T00:00:00Z')


class BackupVerificationTests(unittest.TestCase):
 def test_read_only_preservation_check_accepts_new_rows_and_status_updates_but_rejects_loss(self):
  spec=importlib.util.spec_from_file_location('preservation_check',Path(__file__).resolve().parents[1]/'integrations/server/verify_lead_preservation.py');check=importlib.util.module_from_spec(spec);spec.loader.exec_module(check)
  with TemporaryDirectory(prefix='kolvika-preservation-test-') as folder,patch.dict(os.environ,{'LEADS_DB_PATH':str(Path(folder)/'current.sqlite3')},clear=True):
   current=Path(folder)/'current.sqlite3';backup=Path(folder)/'backup.sqlite3';r.init_db();r.store_lead(r.normalize_lead(payload()))
   from contextlib import closing
   import sqlite3
   with closing(sqlite3.connect(current)) as source,closing(sqlite3.connect(backup)) as dest:source.backup(dest)
   r.update_delivery(REQUEST,amo_status='sent');r.store_lead(r.normalize_lead(payload(request_id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')))
   self.assertEqual(check.verify(backup,current),(1,2))
   with r.connect_db() as conn:conn.execute('DELETE FROM leads WHERE request_id=?',(REQUEST,))
   with self.assertRaises(ValueError):check.verify(backup,current)

if __name__=='__main__':unittest.main()
