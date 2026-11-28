export function bookingPackageGuidance(items){
 const names=items.map(row=>row.name||'');
 if(names.length&&names.every(name=>/^(Tóc chạm vai hoặc ngắn hơn|Tóc qua vai)$/.test(name)))return 'Thả tóc tự nhiên và so ngọn tóc với vai: ngọn tóc chạm vai hoặc ở trên vai chọn “Tóc chạm vai hoặc ngắn hơn”; dài xuống dưới vai chọn “Tóc qua vai”.';
 if(names.some(name=>name.startsWith('Phần móng nối nhô ')))return 'Đo phần móng muốn nối nhô khỏi đầu ngón, không tính toàn bộ chiều dài móng. Ví dụ: nhô 2 mm chọn 1–3 mm; nhô 4 mm chọn trên 3–5 mm.';
 if(names.some(name=>/^Mi [35]D ·/.test(name)))return '3D và 5D là số sợi mi trong mỗi chùm: 3 hoặc 5 sợi. Chọn kiểu mong muốn; cơ sở sẽ tư vấn mức phù hợp khi phục vụ.';
 if(names.some(name=>name.startsWith('Cẳng tay (')))return 'Chọn vùng cần wax: từ khuỷu đến cổ tay, từ gối đến cổ chân, hoặc toàn bộ tay/chân. Mỗi gói áp dụng cho tay hoặc chân.';
 return 'Giá hiển thị là giá trọn gói, không phải khoản cộng thêm. Thời lượng của gói được dùng để tìm giờ trống.';
}
