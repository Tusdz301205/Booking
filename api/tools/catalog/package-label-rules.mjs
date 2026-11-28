// Demo catalogue conventions. These are configured scopes, not salon-industry standards.
const shoulder='Tóc chạm vai hoặc ngắn hơn',pastShoulder='Tóc qua vai';
const rules={
 'Balayage nâu khói':{VUA:shoulder,DAI:pastShoulder},
 'Cắt tạo kiểu nữ':{NGAN:shoulder,DAI:pastShoulder},
 'Nhuộm một màu không tẩy':{'NGANG-VAI':shoulder,'QUA-VAI':pastShoulder},
 'Nhuộm thời trang':{NGAN:shoulder,DAI:pastShoulder},
 'Uốn lơi Hàn Quốc':{'NGANG-VAI':shoulder,'QUA-VAI':pastShoulder},
 'Nối móng úp gel':{NGAN:'Phần móng nối nhô 1–3 mm khỏi đầu ngón',VUA:'Phần móng nối nhô trên 3–5 mm khỏi đầu ngón'},
 'Nối mi volume':{'3D':'Mi 3D · 3 sợi mi mỗi chùm','5D':'Mi 5D · 5 sợi mi mỗi chùm'},
 'Facial cấp ẩm chuyên sâu':{'TIEU-CHUAN':'Chăm sóc da mặt · 75 phút','MO-RONG':'Da mặt + massage cổ vai · trọn gói 100 phút'},
 'Massage tinh dầu sả chanh':{'60P':'Massage tinh dầu · 60 phút','90P':'Massage tinh dầu · 90 phút'},
 'Vẽ móng theo mẫu':{'HAI-NGON':'Vẽ 2 móng theo mẫu','MUOI-NGON':'Vẽ đủ 10 móng theo mẫu'},
 'Wax chân tay':{NUA:'Cẳng tay (khuỷu–cổ tay) hoặc cẳng chân (gối–cổ chân)',TOAN:'Toàn bộ tay hoặc toàn bộ chân'},
};
export function packageLabel(service,code){return rules[service]?.[code];}
