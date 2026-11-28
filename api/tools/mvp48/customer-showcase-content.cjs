// Entirely fictional DEVELOPMENT content. No claims about real salons, people,
// qualifications, visits or endorsements. Existing editorial art is illustrative.
const salons = [
  ['may-toc','Mây Tóc Atelier','Quận 1','Nguyễn Thị Minh Khai','hair-care','Tóc', 'Không gian nhỏ tông kem, tư vấn dáng tóc theo nếp sinh hoạt và thời gian chăm sóc tại nhà.', [
    ['Cắt tạo kiểu nữ',250000,60,'Tư vấn khuôn mặt, gội nhẹ, cắt và sấy vào nếp.'],
    ['Gội thư giãn thảo mộc',150000,45,'Làm sạch da đầu, massage nhẹ vùng cổ vai và sấy khô.'],
    ['Nhuộm nâu trà không tẩy',890000,150,'Tư vấn nền tóc và thử lọn trước khi lên màu nâu tự nhiên.'],
    ['Uốn lơi ngang vai',1200000,180,'Kiểm tra độ khỏe tóc, uốn sóng lơi và hướng dẫn dưỡng tại nhà.'],
    ['Phục hồi tóc khô',450000,75,'Ủ dưỡng và hấp ẩm cho thân tóc khô, không cam kết hiệu quả điều trị.'],
    ['Sấy tạo kiểu dự tiệc',180000,45,'Sấy phồng hoặc lọn mềm, có trao đổi kiểu mong muốn trước khi làm.']]],
  ['nang-mong','Nắng Móng Studio','Quận 3','Võ Văn Tần','nail-care','Nail','Bàn làm móng sáng tự nhiên, bảng màu nhẹ và hẹn giờ riêng cho từng khách.', [
    ['Sơn gel một màu',180000,60,'Sửa dáng móng, chăm viền da nhẹ và sơn gel một màu tự chọn.'],
    ['Nail thạch trong',240000,75,'Lớp thạch trong mỏng, hoàn thiện bề mặt và dưỡng viền móng.'],
    ['Nail mắt mèo ánh nhẹ',280000,90,'Hiệu ứng ánh từ trên nền màu, phù hợp móng ngắn hoặc vừa.'],
    ['Vẽ hoa nhỏ hai ngón',320000,100,'Sơn nền và vẽ tay hai ngón điểm nhấn theo mẫu thống nhất.'],
    ['Chăm sóc móng chân',160000,50,'Ngâm chân, sửa dáng và làm sạch nhẹ; không bao gồm sơn gel.'],
    ['Tháo gel và dưỡng móng',80000,30,'Tháo lớp gel cũ nhẹ nhàng, rút ngắn và dưỡng bề mặt móng.']]],
  ['la-em','Lá Êm Spa','Bình Thạnh','Phan Văn Trị','spa-wellness','Spa','Phòng thư giãn yên tĩnh, lựa chọn lực massage theo sở thích và nghỉ ngắn sau buổi chăm sóc.', [
    ['Massage thư giãn toàn thân',420000,90,'Massage lực nhẹ đến vừa, trao đổi vùng cần tránh trước buổi.'],
    ['Chăm sóc cổ vai gáy',230000,45,'Thả lỏng vùng vai và lưng trên, không thay thế chăm sóc y tế.'],
    ['Gội đầu dưỡng sinh',190000,60,'Gội làm sạch, massage da đầu và thư giãn cổ vai bằng tay.'],
    ['Ngâm chân thảo mộc',120000,30,'Ngâm nước ấm, lau khô và dưỡng chân sau ngày đi lại nhiều.'],
    ['Massage đá ấm',490000,90,'Đá ấm kết hợp thao tác nhẹ, kiểm tra nhiệt độ trước khi dùng.'],
    ['Chăm sóc lưng thư giãn',290000,60,'Làm sạch lưng, dưỡng ẩm và massage thư giãn nhẹ nhàng.']]],
  ['suong-da','Sương Da Room','Phú Nhuận','Phan Xích Long','skincare','Chăm sóc da','Ưu tiên làm sạch dịu nhẹ, trao đổi sản phẩm đang dùng và quy trình chăm sóc không xâm lấn.', [
    ['Chăm sóc da cấp ẩm',350000,75,'Làm sạch, đắp mặt nạ ẩm và dưỡng khóa ẩm phù hợp tình trạng da.'],
    ['Làm sạch da dịu nhẹ',280000,60,'Làm sạch hai bước và massage nhẹ, không nặn mụn xâm lấn.'],
    ['Chăm sóc da sau nắng',390000,75,'Làm dịu và cấp ẩm, hỏi tiền sử nhạy cảm trước khi chọn sản phẩm.'],
    ['Chăm sóc da dầu cơ bản',330000,70,'Làm sạch bề mặt, mặt nạ và dưỡng nhẹ; không cam kết trị mụn.'],
    ['Massage mặt thư giãn',220000,45,'Massage tay nhẹ vùng mặt và cổ, kết thúc bằng kem dưỡng.'],
    ['Chăm sóc da tối giản',250000,50,'Buổi làm sạch và dưỡng ẩm ngắn cho lịch sinh hoạt bận rộn.']]],
  ['moc-toc','Mộc Tóc House','Tân Bình','Bàu Cát','hair-care','Tóc','Phong cách gọn gàng dễ chăm, tư vấn rõ giá và thời gian trước khi bắt đầu.', [
    ['Cắt tóc layer nhẹ',220000,60,'Tỉa lớp vừa phải theo độ dày tóc, có gội và sấy hoàn thiện.'],
    ['Gội và sấy tự nhiên',130000,40,'Gội làm sạch và sấy khô theo nếp tóc, không dùng hóa chất tạo kiểu.'],
    ['Nhuộm nâu hạt dẻ',790000,140,'Màu nâu không tẩy trên nền phù hợp, thử lọn khi cần thiết.'],
    ['Duỗi phồng chân tóc',950000,160,'Tư vấn tình trạng tóc trước khi duỗi, giữ độ phồng tự nhiên.'],
    ['Ủ dưỡng tóc mềm',320000,60,'Bổ sung dưỡng ẩm cho thân và ngọn tóc, sấy nhiệt vừa.'],
    ['Cắt mái và chỉnh form',100000,30,'Chỉnh mái và đường viền để duy trì kiểu tóc hiện tại.']]],
  ['hong-mong','Hồng Móng Corner','Quận 7','Nguyễn Thị Thập','nail-care','Nail','Góc nail màu hồng đất, nhận mẫu tối giản và dành thời gian tư vấn độ dài phù hợp công việc.', [
    ['Nail nude công sở',210000,65,'Sửa dáng và sơn gel tông nude từ bảng màu hiện có.'],
    ['French đầu móng mảnh',290000,90,'Sơn nền tự nhiên và kẻ đầu móng mảnh theo độ dài mong muốn.'],
    ['Nail ombre sữa',310000,95,'Chuyển sắc nhẹ trên móng thật, hoàn thiện mặt bóng.'],
    ['Nail đính điểm nhỏ',350000,100,'Thiết kế điểm nhấn nhỏ trên hai ngón, thống nhất mẫu trước buổi.'],
    ['Sơn gel chân',190000,60,'Chăm viền da và sơn một màu, không bao gồm xử lý bệnh lý móng.'],
    ['Dưỡng tay và sửa móng',110000,35,'Sửa dáng móng thật, dưỡng tay và massage tay ngắn.']]],
  ['an-nhien','An Nhiên Wellness','Thủ Đức','Võ Văn Ngân','spa-wellness','Spa','Không gian thư giãn chậm rãi, có khoảng nghỉ giữa các lịch và tư vấn lực massage trước buổi.', [
    ['Massage tinh dầu dịu nhẹ',390000,90,'Hỏi sở thích mùi và lực tay, massage thư giãn toàn thân.'],
    ['Thư giãn bàn chân',210000,50,'Ngâm ấm và massage bàn chân nhẹ, không phải dịch vụ điều trị.'],
    ['Gội đầu và thư giãn vai',170000,60,'Gội hai bước, massage da đầu và vùng vai nhẹ nhàng.'],
    ['Chăm sóc cơ thể dưỡng ẩm',450000,90,'Làm sạch bề mặt và dưỡng ẩm, kiểm tra nhạy cảm sản phẩm.'],
    ['Massage lưng lực vừa',260000,60,'Tập trung vùng lưng, tùy chỉnh lực theo phản hồi của khách.'],
    ['Thư giãn đầu cổ',160000,40,'Massage đầu cổ bằng tay, phù hợp buổi nghỉ ngắn giữa ngày.']]],
  ['ban-mai','Ban Mai Skin Studio','Quận 10','Sư Vạn Hạnh','skincare','Chăm sóc da','Phòng chăm sóc sáng và gọn, quy trình giải thích từng bước, tập trung dưỡng ẩm và thư giãn.', [
    ['Chăm sóc da ẩm mịn',320000,70,'Làm sạch dịu và mặt nạ cấp ẩm, kết thúc bằng dưỡng da.'],
    ['Làm sạch da cơ bản',260000,55,'Làm sạch bề mặt và chăm sóc nhẹ, không xâm lấn.'],
    ['Chăm sóc da nhạy cảm',380000,80,'Trao đổi tiền sử kích ứng, thử sản phẩm và dưỡng dịu nhẹ.'],
    ['Massage mặt nâng niu',200000,45,'Thao tác thư giãn bằng tay và dưỡng ẩm, không hứa thay đổi cấu trúc da.'],
    ['Chăm sóc da trước sự kiện',420000,90,'Làm sạch, cấp ẩm và dưỡng bề mặt; nên đặt trước ngày sự kiện.'],
    ['Dưỡng da và cổ',300000,65,'Chăm sóc mặt và cổ với sản phẩm dưỡng ẩm nhẹ.']]],
].map(([key,name,district,street,art,category,description,services])=>({key,name,district,street,art,category,description,services:services.map(([name,price,durationMinutes,description])=>({name,price,durationMinutes,description}))}));
const voices = [
  [5,'Mê xỉu luôn á, {service} làm xong nhìn gọn xinh iu. {staff} hỏi kỹ ý mình, không tự thêm bước hay phụ phí.'],
  [4,'Mình đặt {service} giờ trưa, được nhắc lại thời lượng trước khi làm. {staff} nhẹ tay; chỗ để xe hơi nhỏ nên đến sớm chút sẽ tiện hơn.'],
  [5,'Tôi hài lòng với buổi {service}. Nhân viên {staff} giải thích rõ các bước, dụng cụ gọn sạch và giá đúng như lúc đặt.'],
  [3,'{service} ổn trong tầm giá, {staff} làm cẩn thận nhưng mình chờ khoảng 15 phút. Mong salon báo trước khi lịch bị trễ.'],
  [2,'Mình đã trao đổi mong muốn trước buổi {service} nhưng kết quả chưa hợp ý. {staff} có lắng nghe, tuy nhiên phần tư vấn ban đầu còn vội.'],
  [4,'Đi lần đầu hơi ngại mà {staff} nói chuyện dễ chịu ghê. {service} vừa thời gian đã báo; nhạc nền hơi lớn với mình, còn lại ổn áp.'],
  [1,'Tôi chưa hài lòng với trải nghiệm {service}: phải chờ lâu và không được chủ động thông báo. {staff} có xin lỗi nhưng việc sắp xếp lịch cần cải thiện.'],
  [5,'{service} đúng kiểu mình cần, nhẹ nhàng mà chỉn chu. Cảm ơn {staff} đã hỏi lại từng chút, về nhà vẫn thấy vui vì dành được thời gian cho bản thân.'],
];
const names=['Ngọc Anh','Thu Hà','Minh Châu','Thanh Trúc','Bảo Ngân','Hồng Vân','Lan Phương','Yến Nhi','Mai Hương','Khánh Linh','Thảo Vy','Quỳnh Như','Diệu Linh','Mỹ Duyên','Kim Anh','Hải Yến'];
module.exports={salons,voices,names,provenance:'Fictional DEVELOPMENT dataset only; all salons, staff, customers, visits and reviews are synthetic. Editorial media is illustrative, never customer result evidence. Never deploy this seed to production.'};
