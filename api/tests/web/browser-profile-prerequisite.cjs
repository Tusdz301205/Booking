// Domain browser suites explicitly open the personal profile after login.
// Owner's default landing is now the restored operational dashboard.
exports.openProfile=async(p)=>{
 await p.waitForURL(url=>/^\/(salon|admin)(\/|$)/.test(url.pathname));
 await p.evaluate(()=>{const url=new URL(location.href);url.pathname=url.pathname.startsWith('/admin')?'/admin/profile':'/salon/account';history.pushState({},'',url.pathname+url.search);dispatchEvent(new PopStateEvent('popstate'));});
};
