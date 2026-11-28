const { harness }=require('./public-resource-harness.cjs'),{booking}=require('./own-reviews-fixture.cjs'),{all}=require('./history-screen-harness.cjs');
exports.setup=()=>{
 const row=booking(),submits=[],closes=[];const h=harness({entry:'src/components/WriteReviewSheet.tsx',also:['src/utils/reviewForm.ts'],mocks:{'react-native':{Pressable:'Pressable',Text:'Text',View:'View',StyleSheet:{create:v=>v}},'@expo/vector-icons':{Ionicons:'Ionicons'},'../ui':Object.fromEntries(['AppButton','SheetModal','TextField'].map(n=>[n,n]))}});
 const services=row.items.map(unit=>({id:unit.id,staffId:unit.staffId,staffName:unit.staff.name,serviceName:[unit.comboNameSnapshot,unit.serviceNameSnapshot,unit.variantNameSnapshot].filter(Boolean).join(' · ')})),props={visible:true,services,isSubmitting:false,onClose:()=>closes.push(true),onSubmit:(...args)=>submits.push(args)};
 const render=()=>h.render(props),frame=()=>{const v=render();h.flush();return v;};
  const groups=tree=>all(tree,v=>v.props?.accessibilityRole==='radiogroup'),fields=tree=>all(tree,v=>v.type==='TextField'),button=tree=>all(tree,v=>v.type==='AppButton')[0];
  function fill(){frame();let tree=frame();for(let i=0;i<props.services.length+1;i++){const group=groups(tree)[i],star=all(group,v=>v.type==='Pressable')[3];star.props.onPress();tree=frame();}return tree;}
 return{h,row,props,services,submits,closes,render,frame,fill,groups,fields,button,form:h.modules['src/utils/reviewForm.ts']};
};
