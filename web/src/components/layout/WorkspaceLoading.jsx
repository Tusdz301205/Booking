import React from 'react';
import {Card,Page,Skeleton} from '../ui';

export default function WorkspaceLoading(){
  return <Page className="min-h-[calc(100dvh-12rem)]" ><div role="status" aria-live="polite"><span className="bb-sr-only">Đang tải nội dung…</span><Card className="p-4"><Skeleton rows={1}/></Card><div className="mt-6"><Skeleton rows={6}/></div></div></Page>;
}
