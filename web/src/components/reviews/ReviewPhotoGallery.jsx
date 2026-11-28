import {useEffect,useState} from 'react';
import {ImageOff} from 'lucide-react';
import {mediaApi} from '../../api/apiClient';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {publicImageSources} from '../../utils/mediaUrl';
import '../../styles/review-photos.css';

function ReviewPhoto({photo,index}) {
 const [state,setState]=useState({}),isPublic=photo.contentUrl?.includes('/media/public/'),lease=captureSessionGeneration();
 useEffect(()=>{if(isPublic)return;let active=true,url;
  mediaApi.privateContent(photo.mediaId).then(blob=>{if(!active||!isSessionGenerationCurrent(lease))return;if(!['image/png','image/jpeg','image/webp'].includes(blob.type))throw Error('Invalid image');url=URL.createObjectURL(blob);setState({url});}).catch(()=>{if(active&&isSessionGenerationCurrent(lease))setState({error:true});});
  return()=>{active=false;if(url)URL.revokeObjectURL(url);};
 },[photo.mediaId,isPublic]);
 const src=isPublic?(import.meta.env.VITE_API_BASE||'/api/v1')+'/media/public/'+encodeURIComponent(photo.mediaId):state.url;
 const preview=isPublic?publicImageSources('/api/v1/media/public/'+photo.mediaId):null;
 return state.error?<span className="bb-review-photo-error" role="img" aria-label="Ảnh trải nghiệm chưa tải được"><ImageOff size={20}/></span>:src?<a href={src} target="_blank" rel="noreferrer" aria-label={`Mở ảnh trải nghiệm ${index+1}`}><img src={preview?.src||src} srcSet={preview?.srcSet} sizes="120px" alt={`Ảnh trải nghiệm ${index+1}`} loading="lazy" onError={()=>setState({error:true})}/></a>:<span className="bb-review-photo-loading" aria-label="Đang tải ảnh trải nghiệm"/>;
}
export default function ReviewPhotoGallery({photos=[]}) {
 if(!photos.length)return null;
 return <div className="bb-review-photo-gallery" aria-label="Ảnh trải nghiệm">{photos.slice(0,5).map((photo,index)=><ReviewPhoto key={photo.id||photo.mediaId} photo={photo} index={index}/>)}</div>;
}
