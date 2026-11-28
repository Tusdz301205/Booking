const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {web,webRequire}=require('./presentation-harness.cjs');
test('an open action menu retains focus across parent updates; Escape and outside clicks still dismiss it',async t=>{
 const source=path.join(web,'src/components/appointments/BookingDetail.jsx');
 const built=await webRequire('esbuild').build({stdin:{resolveDir:web,loader:'jsx',contents:`
 import React,{useEffect,useState} from 'react';import{createRoot}from'react-dom/client';
 import{Drawer}from'./src/components/ui';import{OtherActions}from'./src/components/appointments/BookingDetail';
 function App(){const[tick,setTick]=useState(0);useEffect(()=>{const timer=setInterval(()=>setTick(n=>n+1),75);return()=>clearInterval(timer);},[]);
 return <Drawer open title="Test booking" onClose={()=>{window.closedAt=tick;}} footer={<OtherActions actions={['CANCELLED','NO_SHOW']} disabled={false} onChoose={action=>{window.chosen=action;window.chooseCount=(window.chooseCount||0)+1;}}/>}><button>Outside menu</button><span id="tick">{tick}</span></Drawer>;}
 createRoot(document.getElementById('root')).render(<App/>);`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"test"'},plugins:[{name:'isolated-real-menu',setup(build){build.onLoad({filter:/BookingDetail\.jsx$/},args=>{if(args.path!==source)return;const text=fs.readFileSync(source,'utf8'),body=text.slice(text.indexOf('function OtherActions('),text.indexOf('export default function BookingDetail'));
 return {loader:'jsx',contents:`import React,{useEffect,useId,useRef,useState}from'react';import{Ellipsis,UserRoundX,XCircle}from'lucide-react';import{Button}from'../ui';import{BOOKING_ACTIONS}from'./BookingDecision';export ${body}`};});}}]});
 const {chromium,expect}=webRequire('@playwright/test'),browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setContent('<div id="root"></div>');await page.addScriptTag({content:built.outputFiles[0].text});
 const trigger=page.getByRole('button',{name:'Thao tác khác',exact:true}),menu=page.getByRole('group',{name:'Thao tác bổ sung'});
 await trigger.click();await expect(menu).toBeVisible();const item=menu.getByRole('button',{name:'Hủy lịch hẹn',exact:true});await item.focus();
 const before=Number(await page.locator('#tick').textContent());await page.waitForFunction(start=>Number(document.getElementById('tick').textContent)>start+16,before);
 await expect(menu).toBeVisible();await expect(item).toBeFocused();await item.click();assert.equal(await page.evaluate(()=>window.chosen),'CANCELLED');assert.equal(await page.evaluate(()=>window.chooseCount),1);
 await trigger.click();await page.keyboard.press('Escape');await expect(menu).toBeHidden();await expect(trigger).toBeFocused();assert.equal(await page.evaluate(()=>window.closedAt),undefined);
 await trigger.click();await page.getByRole('button',{name:'Outside menu',exact:true}).click();await expect(menu).toBeHidden();
 await page.keyboard.press('Escape');await expect.poll(()=>page.evaluate(()=>window.closedAt)).toBeGreaterThan(before);assert.deepEqual(errors,[]);
});
