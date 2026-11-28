import StableSurface from '../ui/StableSurface';
import {useEffect,useLayoutEffect} from 'react';
import {useLocation} from 'react-router-dom';
import {PublicFooter,PublicHeader} from '../public/PublicChrome';

export function PublicShell({children,compact=false,showFooter=true,luxury=true}) {
  const location=useLocation();
  useLayoutEffect(()=>{if(!location.hash)window.scrollTo({top:0,left:0,behavior:'instant'});},[location.pathname]);
  useEffect(()=>{if(!location.hash)return;const target=document.getElementById(location.hash.slice(1));if(target)window.requestAnimationFrame(()=>{target.focus({preventScroll:true});target.scrollIntoView({block:'start'});});},[location.pathname,location.hash,location.key]);
  return <div className={`bb-public-shell${luxury?' bb-public-shell--luxury':''}${location.pathname!=='/'?' bb-public-shell--interior':''}`}><PublicHeader luxury={luxury}/><StableSurface as="main" id="main-content" className={compact?'bb-public-main bb-public-main--full':'bb-public-main bb-public-main--contained'}>{children}</StableSurface>{showFooter?<PublicFooter luxury={luxury}/>:null}</div>;
}
