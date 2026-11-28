import '../../styles/brand.css';
import React from 'react';
import {BRAND} from '../../config/brand';

export function BrandMark({size = 36, className = ''}) {
  return <img className={'bb-brand-mark ' + className} src={BRAND.mark} width={size} height={size} alt="" aria-hidden="true" decoding="async"/>;
}

export function BrandWordmark({className = ''}) {
  return <span className={'bb-brand-wordmark ' + className}><img src={BRAND.wordmark} alt={BRAND.name} decoding="async"/></span>;
}

export function BrandLogo({size = 36, subtitle, className = ''}) {
  return <span className={'bb-brand ' + className}><BrandMark size={size}/><span className="bb-brand__text"><BrandWordmark/>{subtitle ? <small>{subtitle}</small> : null}</span></span>;
}

export default BrandLogo;
