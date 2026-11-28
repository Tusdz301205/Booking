import React from 'react';
import {Bell,CheckCheck} from 'lucide-react';
import {Button,Card,Page,PageHeader,Select} from '../ui';
import '../../styles/notification-detail.css';

export function NotificationListLoading(){return <Card className="bb-notification-list-loading" role="status" aria-label="Đang tải thông báo"><span className="sr-only">Đang tải thông báo…</span>{[0,1,2].map(i=><div key={i} aria-hidden="true"><span className="bb-notification-placeholder-icon"><Bell size={18}/></span><span><i/><i/></span></div>)}</Card>;}
export default function NotificationInboxLoading(){return <Page className="max-w-5xl bb-notification-inbox"><PageHeader eyebrow="Tài khoản khách hàng" title="Thông báo" description="Danh sách thông báo cá nhân." actions={<Button variant="secondary" size="sm" disabled><CheckCheck size={15}/>Đọc tất cả</Button>}/><Card className="grid gap-3 p-3 sm:grid-cols-[minmax(12rem,1fr)_auto]"><Select aria-label="Lọc trạng thái" disabled><option>Tất cả trạng thái</option></Select><Button variant="secondary" disabled>Tải lại thông báo</Button></Card><div className="bb-notification-results"><NotificationListLoading/></div><p className="bb-notification-refresh-status" role="status">Đang tải thông báo…</p></Page>;}
