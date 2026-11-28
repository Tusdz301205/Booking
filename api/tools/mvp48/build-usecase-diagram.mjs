// Native SVG UML Usecase diagram. Associations show primary participation,
// not a grant of every command within a grouped Usecase.
import fs from 'node:fs';
import {createRequire} from 'node:module';
const actors={Customer:{x:110,y:760},Owner:{x:1690,y:500},Receptionist:{x:1690,y:960},Admin:{x:1690,y:1320},Guest:{x:110,y:250}};
const cases={
 UC01:{x:900,y:170,label:['Identity and workspace'],actors:['Customer','Owner','Receptionist','Admin']},
 UC02:{x:1200,y:340,label:['Salon onboarding and approval','Owner submits / Admin reviews'],actors:['Owner','Admin']},
 UC03:{x:1200,y:500,label:['Catalog and schedules'],actors:['Owner']},
 UC04:{x:600,y:340,label:['Discover public services','Includes eligible public media'],actors:['Guest','Customer']},
 UC05:{x:600,y:470,label:['Price and select capacity'],actors:['Customer']},
 UC06:{x:600,y:600,label:['Create Booking'],actors:['Customer']},
 UC07:{x:600,y:730,label:['Create recurring plan'],actors:['Customer']},
 UC08:{x:1200,y:660,label:['Operate salon Booking','Only Owner completes Booking'],actors:['Owner','Receptionist']},
 UC09:{x:600,y:860,label:['Cancel own Booking'],actors:['Customer']},
 UC10:{x:600,y:990,label:['Request and review change','Customer requests / salon reviews'],actors:['Customer','Owner','Receptionist']},
 UC11:{x:600,y:1120,label:['Create purchased-item reviews'],actors:['Customer']},
 UC12:{x:1200,y:820,label:['Manage result media and consent'],actors:['Owner']},
 UC13:{x:900,y:1420,label:['Receive own notifications'],actors:['Customer','Owner','Receptionist','Admin']},
 UC14:{x:1200,y:980,label:['Owner operational reporting'],actors:['Owner']},
 UC15:{x:1200,y:1140,label:['Admin directory and reporting'],actors:['Admin']},
 UC16:{x:600,y:1250,label:['Own profile history and Favorites'],actors:['Customer']},
};
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;');
const nodes=[],edges=[];
for(const [id,c] of Object.entries(cases)){
 const y=c.y-(c.label.length===1?0:10);
 nodes.push(`<g id="${id}" data-usecase="${id}"><ellipse cx="${c.x}" cy="${c.y}" rx="200" ry="48" fill="#fff" stroke="#202020" stroke-width="2"/><text x="${c.x}" y="${y}" text-anchor="middle" font-size="21"><tspan font-weight="bold">${id}</tspan>${c.label.map((l,i)=>`<tspan x="${c.x}" dy="${i===0?22:22}" font-size="${i?17:20}">${esc(l)}</tspan>`).join('')}</text></g>`);
 for(const a of c.actors){
  const actor=actors[a],right=actor.x>900,ax=actor.x+(right?-28:28),ay=actor.y,tx=c.x+(right?200:-200),ty=c.y;
  let d=`M${ax},${ay} L${tx},${ty}`;
  if(id==='UC10'&&right){const lane=a==='Owner'?1044:1062;d=`M${ax},${ay} H${a==='Owner'?1510:1530} V${lane} H850 V${ty} H${tx}`;}
  // Route shared identity/inbox lines through free center lanes.
  if(id==='UC01'){const lane=right?(a==='Admin'?1550:1570):240;d=`M${ax},${ay} H${lane} V90 H${c.x} V${c.y-48}`;}
  if(id==='UC13'){const lane=right?(a==='Admin'?1560:1580):230;d=`M${ax},${ay} H${lane} V1510 H${c.x} V${c.y+48}`;}
  edges.push(`<path id="${a}-${id}" data-actor="${a}" data-usecase="${id}" d="${d}" fill="none" stroke="#777" stroke-width="1.5"/>`);
 }
}
const figures=Object.entries(actors).map(([a,{x,y}])=>`<g id="actor-${a}" data-actor="${a}" stroke="#202020" stroke-width="2.5" fill="none"><circle cx="${x}" cy="${y-54}" r="15"/><path d="M${x},${y-39} V${y+12} M${x-28},${y-14} H${x+28} M${x},${y+12} l-24,32 M${x},${y+12} l24,32"/><text x="${x}" y="${y+72}" text-anchor="middle" fill="#202020" stroke="none" font-size="21">${a==='Admin'?'Platform Admin':a}</text><text x="${x}" y="${y+97}" text-anchor="middle" fill="#555" stroke="none" font-size="17">${a==='Customer'?'Mobile':a==='Guest'?'Public browsing':'Web'}</text></g>`);
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1640" viewBox="0 0 1800 1640"><title>BeautyBook MVP48 UML Usecase diagram</title><desc>Five concrete actors, sixteen Usecases and twenty-seven primary participation associations. StaffProfile is a resource, not an actor. Associations do not override live scope or command permissions.</desc><rect width="1800" height="1640" fill="white"/><g font-family="Arial, sans-serif" fill="#202020"><text x="900" y="40" text-anchor="middle" font-size="30" font-weight="bold">BeautyBook MVP48 Usecase</text><rect id="system-boundary" x="270" y="105" width="1260" height="1390" fill="#fafafa" stroke="#202020" stroke-width="2"/><text x="900" y="80" text-anchor="middle" font-size="22">BeautyBook system boundary</text>${edges.join('\n')}${nodes.join('\n')}${figures.join('\n')}<text x="900" y="1570" text-anchor="middle" font-size="20">Primary participation only. Authorization also requires current session, role, tenant and resource scope.</text><text x="900" y="1600" text-anchor="middle" font-size="18">UC10: Owner / Receptionist review. UC12: public gallery reading is in UC04. StaffProfile has no login.</text></g></svg>`;
const dir='docs/beautybook-mvp48/diagrams';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(dir+'/USECASES_MVP48.svg',svg);
fs.writeFileSync(dir+'/USECASE_RELATIONS.json',JSON.stringify({actors:Object.keys(actors),usecases:Object.entries(cases).map(([id,c])=>({id,actors:c.actors})),associations:edges.length,semantics:'Primary participation, not blanket command permission; exact guards remain authoritative'},null,2)+'\n');
const req=createRequire('C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp/package.json');
await req('sharp')(Buffer.from(svg)).png().toFile(dir+'/USECASES_MVP48.png');
console.log(JSON.stringify({actors:5,usecases:16,associations:edges.length,status:'RENDERED'}));
