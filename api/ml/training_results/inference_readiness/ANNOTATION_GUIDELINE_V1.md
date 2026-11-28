# Hướng dẫn gán nhãn ABSA dịch vụ làm đẹp — phiên bản 1 (GlowMe, taxonomy `beauty-4-v1`)

| Mục | Nội dung |
|---|---|
| Phiên bản | `v1`, lập ngày 02/11/2026 |
| Trạng thái | **Dùng được cho vòng luyện tập và pilot.** Mục §13 và §17 còn **vấn đề chưa chốt**, cần chủ dự án quyết định trước khi gán test chính thức |
| Áp dụng cho | Người gán nhãn review tiếng Việt về salon, tóc, nail, spa, da, mi, mày… |
| Taxonomy | Giữ đúng taxonomy mà checkpoint E1 đã học: `SERVICE_QUALITY`, `STAFF_ATTITUDE`, `WAIT_TIME`, `PRICE`; nhãn `NOT_MENTIONED=0`, `POS=1`, `NEG=2`, `NEU=3` |
| Nguồn quy tắc | (1) Guideline của dữ liệu train: `training_results/dataset/reports/DATA_GENERATION_REPORT.md` §4. (2) Ngân hàng mệnh đề có nhãn: `training_results/dataset/scripts/generator_data/beauty_*.txt`. (3) Quyết định của chủ dự án ngày 31/10/2026 (STAFF#SKILL → SERVICE_QUALITY; WAITING_TIME → WAIT_TIME theo nghĩa hẹp) |

> Các ví dụ trong tài liệu là **câu minh họa do người soạn viết** để giải thích quy tắc. Chúng không phải dữ liệu, không phải review khách hàng và không dùng để train hay đánh giá.

---

## 1. Mục tiêu và phạm vi

**Mục tiêu.** Với mỗi review, xác định review có nói về từng khía cạnh trong 4 khía cạnh hay không, và nếu có thì cảm xúc là gì. Owner salon cần biết vấn đề nằm ở chất lượng, nhân viên, thời gian chờ hay giá.

**Đơn vị gán nhãn.**
- Một review là một đơn vị. Mỗi review nhận **đúng 4 nhãn**, mỗi khía cạnh một nhãn.
- Đọc **toàn bộ review**, kể cả câu sau "nhưng", câu kết, emoji.
- Chỉ dựa vào **văn bản**. Không dùng số sao, tên salon, dịch vụ đã đặt, dự đoán của model hay nhãn của người khác.

**Không làm.**
- Không đánh dấu vị trí từ (span).
- Không thêm khía cạnh mới.
- Không cho điểm cảm xúc liên tục.
- Không sửa văn bản review.

**Định dạng nộp:** 4 cột `SERVICE_QUALITY, STAFF_ATTITUDE, WAIT_TIME, PRICE`, giá trị `NOT_MENTIONED | POS | NEG | NEU`. Có thêm các cột cờ ở §14.

---

## 2. Định nghĩa từng khía cạnh

### 2.1 `SERVICE_QUALITY` — chất lượng dịch vụ (gồm cả tay nghề)

| Bao gồm | Không bao gồm |
|---|---|
| Kết quả: kiểu tóc, màu, độ đều, form móng, hiệu quả chăm sóc da, cảm giác sau massage | Không gian, decor, nhạc, nhiệt độ, tiếng ồn |
| **Tay nghề, kỹ thuật, độ tỉ mỉ, sự cẩn thận khi thao tác** (STAFF#SKILL cũ đã gộp vào đây) | Vị trí, đường đi, gửi xe |
| Độ bền: màu phai, sơn tróc, mi rụng, nếp uốn giữ bao lâu | Vệ sinh tiệm (sàn, nhà vệ sinh) |
| Mức đáp ứng yêu cầu: "đúng ảnh mẫu", "không giống mình muốn" | **Chỉ nêu tên dịch vụ** ("Nối mi classic", "làm nail ở đây") |
| Tác dụng phụ trực tiếp lên khách: rát da đầu, bong, kích ứng, nổi mụn sau khi làm | Thái độ hay lời tư vấn của nhân viên (thuộc STAFF_ATTITUDE) |
| Sản phẩm dùng trong dịch vụ, **chỉ khi** câu nói về kết quả hay tác dụng lên khách ("thuốc nhuộm làm tóc khô xơ") | Nhận xét chung không có đối tượng ("tuyệt vời", "sẽ quay lại") |

### 2.2 `STAFF_ATTITUDE` — thái độ nhân viên

| Bao gồm | Không bao gồm |
|---|---|
| Thái độ, lịch sự, vui vẻ, niềm nở, cộc lốc, thờ ơ | **Tay nghề, kỹ thuật** (thuộc SERVICE_QUALITY) |
| Giao tiếp, lắng nghe, hỏi han, xin lỗi | Chỉ nhắc tên hay chức danh nhân viên ("chị Lan làm cho mình") |
| **Tư vấn**: giải thích, gợi ý kiểu hợp, khuyên chưa nên làm | Kết quả do nhân viên làm ra ("chị Lan cắt đẹp" → SQ) |
| Cách phục vụ: chu đáo, mời nước, để ý khách | |
| **Chèo kéo bán hàng**, ép mua gói hay sản phẩm (thường là NEG) | |
| Lễ tân, chủ tiệm, thu ngân khi nói về thái độ | |

### 2.3 `WAIT_TIME` — thời gian chờ (nghĩa hẹp)

| Bao gồm | Không bao gồm |
|---|---|
| Chờ đến lượt, phải đợi khi đã tới tiệm | **Thời gian thực hiện dịch vụ** ("làm mất 3 tiếng", "massage 90 phút", "gội nhanh") |
| Trễ giờ hẹn, tiệm bắt khách đợi dù đã đặt lịch | Thời gian chờ kết quả ổn định (lọn uốn vào nếp, vảy mày bong, chờ sơn khô) |
| Đúng giờ hẹn, tới là được làm ngay, không phải chờ | **Giờ mở cửa** ("mở tới 9 giờ tối") |
| Bị bỏ ngồi chờ giữa buổi vì thợ làm cho khách khác | Lịch kín, phải đặt trước nhiều ngày, còn khung giờ trống |
| | Kênh đặt lịch (app, gọi điện) khi không nói tới chuyện phải chờ |

### 2.4 `PRICE` — giá

| Bao gồm | Không bao gồm |
|---|---|
| Mức giá: rẻ, đắt, chát, mềm | Phí của bên thứ ba (gửi xe ở bãi bên cạnh) |
| Giá hợp lý hay đáng tiền so với chất lượng | Từ "giá" không nói về tiền ("đánh giá", "giá như") |
| Minh bạch: báo giá rõ, phát sinh, phụ thu | |
| Khuyến mãi, ưu đãi được áp dụng hay không | |
| **Chỉ nêu giá** ("Cắt tóc 150k") → `NEU` | |

---

## 3. Định nghĩa bốn nhãn

| Nhãn | Mã | Dùng khi |
|---|---|---|
| `POS` | 1 | Có bằng chứng **tích cực** về khía cạnh đó |
| `NEG` | 2 | Có bằng chứng **tiêu cực**, kể cả nói giảm nói tránh ("hơi lâu", "chưa ưng lắm", "hơi chát") |
| `NEU` | 3 | Có **nhắc tới khía cạnh**, nhưng không nghiêng rõ về tốt hay xấu: "tạm ổn", "bình thường", "chờ thêm 10 phút cho khách trước xong", chỉ nêu giá, "giá ngày lễ tăng nhẹ" |
| `NOT_MENTIONED` | 0 | Văn bản **không có bằng chứng** về khía cạnh đó |

Quy ước rút ra từ ngân hàng mệnh đề đã dùng để train:
- "hơi chát" và "khá chát" là PRICE `NEG`.
- "Giá ngày lễ tăng nhẹ" là PRICE `NEU`.
- "Kiểu tóc tạm ổn", "massage ở mức tạm ổn" là SQ `NEU`.
- "Thời gian chờ ở mức bình thường" là WAIT `NEU`.
- "tới là vào làm ngay", "không phải chờ" là WAIT `POS`.

---

## 4. Phân biệt `NEU` và `NOT_MENTIONED`

Câu hỏi then chốt: **người viết có nói về khía cạnh này không?**
- Không nói → `NOT_MENTIONED`.
- Có nói, nhưng không khen cũng không chê → `NEU`.
- Có nói, và có khen hoặc chê → `POS` hoặc `NEG`.

| Câu minh họa | Khía cạnh | Nhãn | Lý do |
|---|---|---|---|
| "Mình làm nail ở đây." | SQ | `NOT_MENTIONED` | Chỉ nêu tên dịch vụ, không đánh giá kết quả |
| "Móng làm tạm ổn, không có gì nổi bật." | SQ | `NEU` | Có đánh giá kết quả, ở mức trung tính |
| "Gội đầu 80k." | PRICE | `NEU` | Chỉ nêu giá |
| "Gội đầu xong về ngủ ngon." | PRICE | `NOT_MENTIONED` | Không có thông tin giá |
| "Chị Hoa làm cho mình." | SA | `NOT_MENTIONED` | Nhắc tên nhân viên, không có thái độ |
| "Mình tới đúng giờ, chờ thêm 10 phút cho khách trước xong." | WAIT | `NEU` | Có thời gian chờ, không kèm đánh giá |

**`NEU` không phải nhãn dự phòng** cho trường hợp không chắc, mâu thuẫn hay khó hiểu. Những trường hợp đó đi theo quy trình ở §13 và §14.

---

## 5. Phân biệt tay nghề và thái độ

| Câu minh họa | SERVICE_QUALITY | STAFF_ATTITUDE |
|---|---|---|
| "Chị Lan tỉa mày rất khéo." | `POS` (tay nghề) | `NOT_MENTIONED` |
| "Chị Lan dễ thương, nói chuyện vui." | `NOT_MENTIONED` | `POS` |
| "Bạn thợ tay nghề non, làm đi làm lại vẫn không ra." | `NEG` | `NOT_MENTIONED` |
| "Thợ tư vấn kỹ kiểu nào hợp mặt mình." | `NOT_MENTIONED` | `POS` (tư vấn) |
| "Cắt đẹp nhưng anh thợ cộc lốc." | `POS` | `NEG` |
| "Làm xong cứ mời mua thêm gói, rất khó chịu." | `NOT_MENTIONED` | `NEG` (chèo kéo) |
| "Nhân viên nhiệt tình nhưng sơn bị lem." | `NEG` | `POS` |

Mẹo nhận biết:
- Nói về **cái làm ra**, hoặc **cách tay thao tác** → SERVICE_QUALITY.
- Nói về **cách đối xử, nói năng, tư vấn** → STAFF_ATTITUDE.

---

## 6. Phân biệt thời gian chờ và thời gian thực hiện dịch vụ

| Câu minh họa | WAIT_TIME | Ghi chú |
|---|---|---|
| "Đặt 3 giờ mà 4 giờ rưỡi mới tới lượt." | `NEG` | Trễ hẹn |
| "Tới là được làm liền, không phải chờ." | `POS` | Phục vụ ngay |
| "Uốn đẹp nhưng làm mất hơn 3 tiếng." | `NOT_MENTIONED` | Thời gian làm dịch vụ, không phải chờ |
| "Massage có 40 phút trong khi gói ghi 60 phút." | `NOT_MENTIONED` | Thời lượng dịch vụ. Có thể là SQ `NEG` nếu người viết chê bị làm thiếu |
| "Ngồi đợi sơn khô 20 phút." | `NOT_MENTIONED` | Chờ kết quả ổn định |
| "Tiệm mở cửa tới 9 giờ tối nên tan làm vẫn ghé kịp." | `NOT_MENTIONED` | Giờ mở cửa |
| "Thợ kín lịch, phải đặt trước cả tuần." | `NOT_MENTIONED` | Lịch trống, không phải chờ tại tiệm |
| "Đang làm thì anh bỏ đi làm cho khách khác, mình ngồi chờ 15 phút với tóc ướt." | `NEG` | Bị bắt chờ giữa buổi |
| "Đông nên làm hơi lâu." | **Cần kiểm duyệt** | Không rõ là chờ hay thời gian làm (§14) |

**Không** tự động gán WAIT_TIME chỉ vì câu có chữ "nhanh", "chậm", "lâu", "phút", "tiếng".

---

## 7. Review có nhiều khía cạnh

- Gán **độc lập từng khía cạnh**. Cảm xúc của khía cạnh này không lan sang khía cạnh khác.
- "nhưng", "bù lại", "được cái", "mỗi tội" thường tách các khía cạnh có cảm xúc khác nhau. Đọc kỹ phạm vi của từng vế.
- Câu kết chung ("sẽ quay lại", "thất vọng") **không** tự gán cho khía cạnh nào. Nếu cả review không nói tới khía cạnh nào, cả 4 là `NOT_MENTIONED`.

| Câu minh họa | SQ | SA | WAIT | PRICE |
|---|---|---|---|---|
| "Màu lên chuẩn, bạn tư vấn nhiệt tình, nhưng chờ gần 1 tiếng dù đã đặt lịch." | POS | POS | NEG | NOT_MENTIONED |
| "Giá hơi chát nhưng làm kỹ, đẹp." | POS | NOT_MENTIONED | NOT_MENTIONED | NEG |
| "Tiệm decor xinh, nhạc chill, sẽ quay lại." | NOT_MENTIONED | NOT_MENTIONED | NOT_MENTIONED | NOT_MENTIONED |

---

## 8. Câu phủ định

- Đọc **phạm vi** của "không, chưa, chẳng, chả, không phải, không hề, đâu có". Không gán cảm xúc chỉ dựa vào việc có từ phủ định.
- "Không phải chờ" là WAIT `POS`. "Không hề rẻ" là PRICE `NEG`. "Không tệ" thường nghiêng tích cực nhẹ; nếu không rõ thì đưa vào kiểm duyệt.
- Phủ định kép: "không phải là không đẹp" → đọc theo nghĩa cuối. Nếu không chắc → kiểm duyệt.
- Câu hỏi tu từ: "Giá vậy mà không đắt à?" → đọc theo ngữ cảnh. Nếu không rõ → kiểm duyệt.

| Câu minh họa | Nhãn |
|---|---|
| "Không phải đợi phút nào." | WAIT `POS` |
| "Nhân viên không nhiệt tình lắm." | SA `NEG` |
| "Giá không rẻ nhưng xứng đáng." | PRICE: **cùng khía cạnh trái chiều** (§13) |
| "Tóc không bị khô như lần trước ở chỗ khác." | SQ `POS` |

---

## 9. Teencode, câu không dấu, lỗi chính tả, emoji

- Gán theo **nghĩa**, không phạt cách viết. Giữ nguyên văn bản, **không sửa** review.
- Teencode thường gặp: `ko/k/hông/hok/kg` = không; `đc/dc` = được; `nv` = nhân viên; `wá/qá` = quá; `vs` = với; `j` = gì; `r` = rồi.
- Câu không dấu: "cat dep, chi my de thuong" nghĩa là cắt đẹp (SQ `POS`) và chị My dễ thương (SA `POS`).
- "150k", "1tr3" là giá, không phải teencode.
- Emoji chỉ được dùng để xác định cảm xúc khi câu có nói rõ khía cạnh ("giá 😤" → PRICE `NEG`). Review chỉ có emoji, không nói khía cạnh → cả 4 là `NOT_MENTIONED`.
- Nếu lỗi chính tả làm nghĩa không rõ → kiểm duyệt (§14), ghi chú cách hiểu.

---

## 10. Nhận xét ngầm, mỉa mai, so sánh

- **Ngầm nhưng rõ đối tượng** thì vẫn gán:
  - "Về gội hai lần là duỗi lại" → SQ `NEG` (độ bền).
  - "Trả tiền xong mới biết tính thêm phí sấy" → PRICE `NEG` (phát sinh).
- **Mỉa mai:** gán theo **ý thật** của người viết và bật cờ `sarcasm`. Ví dụ: "Nhanh ghê, đặt 5 giờ mà 6 rưỡi mới tới lượt" → WAIT `NEG`. Không chắc là mỉa mai → kiểm duyệt.
- **So sánh:** chỉ đánh giá **salon đang được review**. "Đẹp hơn chỗ cũ" → SQ `POS`. "Chỗ cũ chờ lâu lắm, ở đây không" → WAIT `POS`.
- **So sánh thời gian:** "Lần trước đẹp, lần này tệ" → xem §17 (O4).
- Không suy diễn cảm xúc từ chi tiết không có trong câu, ví dụ không đoán "chắc giá cao" vì salon trông sang.

---

## 11. Review ngoài phạm vi bốn khía cạnh

Các nội dung sau **không thuộc 4 khía cạnh**. Khía cạnh tương ứng là `NOT_MENTIONED`:
- không gian, decor, nhạc, máy lạnh, tiếng ồn;
- vị trí, gửi xe;
- vệ sinh tiệm;
- trải nghiệm đặt lịch trên app, khi không nói tới chuyện phải chờ;
- giờ mở cửa;
- câu chuyện cá nhân;
- hài lòng chung chung.

Ví dụ: "Tiệm trong hẻm hơi khó tìm, chỗ để xe chật." → cả 4 là `NOT_MENTIONED`.

Có thể bật cờ `out_of_scope_content` để sau này phân tích. Cờ này **không** thay đổi nhãn.

**Không được ép** nội dung ngoài phạm vi vào khía cạnh gần nhất, ví dụ không gán "máy lạnh hỏng" thành SQ `NEG`.

---

## 12. Review bằng ngôn ngữ khác, rất ngắn, hoặc rác

- Review rất ngắn như "Được.", "Như mọi khi." không có đối tượng → cả 4 là `NOT_MENTIONED`.
- Review bằng ngôn ngữ khác hoặc trộn tiếng Anh → xem §17 (O5).
- Spam, quảng cáo, nội dung không liên quan → bật cờ, đưa vào kiểm duyệt; người điều phối quyết định có loại khỏi tập dữ liệu hay không, theo quy tắc chốt trước.

---

## 13. VẤN ĐỀ CHƯA CHỐT: cùng một khía cạnh có cảm xúc trái chiều

**Hiện trạng.**
- Dữ liệu train Beauty **loại bỏ** các review này: 25 mục nằm trong `metadata/review_queue.csv` và không có trong file train/dev/test. Vì vậy E1 chưa từng thấy loại câu này.
- VLSP 2018 thì gán `NEU`.
- Với dữ liệu thật **không được loại bỏ** các review này, vì sẽ làm lệch tập test.

**Ví dụ:**

| Câu minh họa | Khía cạnh | Vì sao trái chiều |
|---|---|---|
| "Giá không rẻ nhưng xứng đáng với chất lượng." | PRICE | đắt (−) / đáng tiền (+) |
| "Màu nhuộm lên đẹp nhưng chỉ giữ được một tuần." | SQ | kết quả (+) / độ bền (−) |
| "Thợ khéo tay nhưng sóng uốn ra không giống ảnh." | SQ | tay nghề (+) / kết quả (−), do đã gộp STAFF#SKILL |
| "Chị lễ tân vui vẻ, còn anh thợ thì cộc." | SA | hai nhân viên ngược nhau |
| "Chờ hơi lâu nhưng được báo trước nên cũng ổn." | WAIT | chờ (−) / được báo trước (+ hay ~) |

**Quy trình tạm thời, cho tới khi chủ dự án chốt:**
1. **Không** tạo nhãn `MIXED`.
2. **Không** mặc định gán `NEU`.
3. **Không** tự chọn một vế.
4. Bật cờ `mixed_same_aspect` cho đúng khía cạnh đó.
5. Đặt trạng thái kiểm duyệt cho ô đó: để trống nhãn và ghi chú hai vế trái chiều.
6. Các khía cạnh khác của review vẫn gán bình thường.

**Phương án để chủ dự án chọn:**

| Phương án | Cách gán | Ưu điểm | Nhược điểm |
|---|---|---|---|
| A. Theo ý kết luận | Lấy cực tính của vế người viết nhấn mạnh hoặc kết luận cuối | Gần ý người viết; dùng được với đầu ra 4 lớp của E1 | Chủ quan, dễ làm giảm độ đồng thuận giữa người gán |
| B. `NEU` (như VLSP) | Mọi trường hợp trái chiều cùng khía cạnh → `NEU` | Đơn giản, nhất quán | Khác định nghĩa NEU hiện tại ("không nghiêng rõ"); mất thông tin |
| C. Loại khỏi chỉ số chính | Giữ trong dataset có cờ; tính metric chính không có các ô này, báo cáo riêng | Không ép nhãn | Chỉ số chính không còn đại diện cho phân bố tự nhiên |
| D. Kết hợp: cờ + B, báo cáo 2 chỉ số | Gán `NEU` có cờ; báo metric chính cả khi có và khi không có nhóm này | Minh bạch, dùng được với E1 | Báo cáo dài hơn |

**Đề xuất của người soạn:** chọn D, vì nó minh bạch và so được với E1 mà không giấu nhóm khó. Đây **chỉ là đề xuất**. Quyết định thuộc chủ dự án và phải được ghi vào `DECISION_LOG.md` trước khi gán tập test.

---

## 14. Quy trình xác định trường hợp cần kiểm duyệt

Bật trạng thái kiểm duyệt cho một ô (review × khía cạnh) khi gặp:

| Mã | Khi nào |
|---|---|
| `mixed_same_aspect` | Cùng khía cạnh có bằng chứng trái chiều (§13) |
| `wait_vs_duration_unclear` | Không rõ người viết nói về thời gian chờ hay thời gian làm (§6) |
| `target_unclear` | Không rõ câu nói về salon, nhân viên, sản phẩm hay chuyện khác |
| `sarcasm_unclear` | Có thể là mỉa mai nhưng không chắc |
| `meaning_unclear` | Lỗi chính tả hoặc viết tắt làm nghĩa mơ hồ |
| `neu_vs_neg_boundary` | Ranh giới mờ, ví dụ "giá hơi cao so với mặt bằng" (xem §17-O3) |
| `time_reference_unclear` | Không rõ đang đánh giá lần nào (§17-O4) |
| `language_or_spam` | Ngôn ngữ khác, spam, quảng cáo |

Quy trình:
1. Người gán **độc lập**: điền nhãn cho các ô rõ ràng; với ô cần kiểm duyệt, để trống nhãn, bật mã và ghi chú ngắn (trích cụm từ gây mơ hồ).
2. Khi đã có nhãn của hai người, mọi ô **bất đồng** hoặc **có mã kiểm duyệt** được chuyển cho người phân xử.
3. Người phân xử chọn nhãn cuối theo guideline và các quyết định đã chốt, ghi lý do và phiên bản guideline. Không lấy đa số phiếu, không chọn ngẫu nhiên.
4. Ca khó mới gặp → bổ sung vào danh sách ví dụ, tăng phiên bản guideline (v1.1, v1.2…). **Không sửa lại nhãn cũ một cách âm thầm.**

Đồng thuận được đo bằng Cohen's κ cho từng khía cạnh, tính riêng phần phát hiện khía cạnh và phần cực tính. Ngưỡng do chủ dự án chốt; mức đề xuất là κ ≥ 0,70.

---

## 15. Ví dụ gán nhãn đầy đủ

| # | Câu minh họa | SQ | SA | WAIT | PRICE | Ghi chú |
|---|---|---|---|---|---|---|
| 1 | "Nhuộm nâu lạnh lên đúng ảnh, chị tư vấn kỹ, giá 650k." | POS | POS | NM | NEU | Chỉ nêu giá → NEU |
| 2 | "Đặt lịch app, tới đúng giờ là được làm liền." | NM | NM | POS | NM | Kênh đặt lịch không có nhãn; "làm liền" là WAIT |
| 3 | "Sơn gel 2 tuần đã tróc, quay lại thì bị bảo do mình." | NEG | NEG | NM | NM | Độ bền; thái độ đổ lỗi |
| 4 | "Massage tay hơi nhẹ, phòng hơi lạnh." | NEG | NM | NM | NM | "Phòng lạnh" ngoài phạm vi |
| 5 | "nv ko thèm chào, ngồi chờ 30p mới có ng ra" | NM | NEG | NEG | NM | Teencode |
| 6 | "Cắt tóc 120k, tiệm gần nhà." | NM | NM | NM | NEU | |
| 7 | "Làm mất 2 tiếng nhưng màu rất đẹp." | POS | NM | NM | NM | Thời gian làm, không phải chờ |
| 8 | "Giá hợp lý so với chất lượng." | NM | NM | NM | POS | Không gán SQ vì không nói về kết quả |
| 9 | "Chị chủ cứ mời làm thêm liệu trình 3 triệu." | NM | NEG | NM | NM | Chèo kéo; số tiền ở đây là giá gói được mời, không đánh giá giá dịch vụ đã dùng (nếu không chắc → kiểm duyệt) |
| 10 | "Được." | NM | NM | NM | NM | Không có đối tượng |
| 11 | "Da đỡ mụn hẳn sau 3 buổi, bạn kỹ thuật viên nhẹ tay." | POS | NM | NM | NM | "Nhẹ tay" là kỹ thuật → SQ |
| 12 | "Giá ngày lễ tăng nhẹ so với ngày thường." | NM | NM | NM | NEU | Quy ước của dữ liệu train |
| 13 | "Giá hơi chát với sinh viên." | NM | NM | NM | NEG | "hơi chát" → NEG |
| 14 | "Thời gian chờ ở mức bình thường." | NM | NM | NEU | NM | |
| 15 | "Mở cửa tới 10 giờ đêm, tiện cho dân văn phòng." | NM | NM | NM | NM | Giờ mở cửa ngoài phạm vi |

(NM = `NOT_MENTIONED`.)

---

## 16. Các trường hợp dễ nhầm

| Dễ nhầm | Đúng |
|---|---|
| "Chị Lan làm cho mình" → SA `POS` | `NOT_MENTIONED`: chỉ nhắc tên |
| "Tiệm đẹp, sang" → SQ `POS` | `NOT_MENTIONED`: không gian ngoài phạm vi |
| "Làm lâu quá" → WAIT `NEG` | Nếu là thời gian làm → WAIT `NOT_MENTIONED`; nếu không rõ → kiểm duyệt |
| "Tư vấn nhiệt tình" → SQ `POS` | SA `POS` |
| "Tay nghề cao" → SA `POS` | SQ `POS` |
| "Cắt tóc 150k" → PRICE `NOT_MENTIONED` | PRICE `NEU` (chỉ nêu giá) |
| "Sẽ quay lại" → SQ `POS` | Cả 4 `NOT_MENTIONED`, trừ khi có khía cạnh khác |
| "5 sao" hoặc số sao cao → mọi khía cạnh `POS` | Không dùng số sao |
| Mâu thuẫn trong cùng khía cạnh → `NEU` | Theo §13, chưa chốt |

---

## 17. Quyết định đã chốt và vấn đề còn mở

### 17.1 Đã chốt (không được thay đổi khi gán nhãn)

| # | Quyết định | Nguồn |
|---|---|---|
| D1 | Đúng 4 khía cạnh, đúng thứ tự `SERVICE_QUALITY, STAFF_ATTITUDE, WAIT_TIME, PRICE`; nhãn `NOT_MENTIONED=0, POS=1, NEG=2, NEU=3` | `code/common.py`, `dataset/scripts/absa_format.py` |
| D2 | Tay nghề, kỹ thuật → SERVICE_QUALITY | Quyết định ngày 31/10/2026; guideline dữ liệu §4 |
| D3 | Thái độ, giao tiếp, tư vấn, chèo kéo → STAFF_ATTITUDE | Guideline dữ liệu §4 |
| D4 | WAIT_TIME nghĩa hẹp; thời gian làm dịch vụ và thời gian chờ kết quả không thuộc WAIT_TIME | Quyết định ngày 31/10; guideline dữ liệu §4 |
| D5 | Chỉ nêu tên dịch vụ → `NOT_MENTIONED`; chỉ nêu giá → PRICE `NEU` | Guideline dữ liệu §4 |
| D6 | Không gian, vị trí, gửi xe, vệ sinh tiệm, giờ mở cửa, kênh đặt lịch → `NOT_MENTIONED` | Guideline dữ liệu §4; `beauty_context.txt` (@OFF) |
| D7 | Không dùng số sao để suy ra nhãn | Guideline dữ liệu §4 |
| D8 | "tạm ổn / bình thường" → `NEU`; "hơi chát" → `NEG`; "tăng nhẹ" → `NEU` | Ngân hàng mệnh đề train |

### 17.2 Còn mở (cần chủ dự án quyết định)

| # | Vấn đề | Đề xuất của người soạn |
|---|---|---|
| O1 | Cùng khía cạnh trái chiều (§13) | Phương án D |
| O2 | "ổn", "ok" đứng một mình (không có "tạm"): `POS` hay `NEU`? | `POS` nếu là lời khen ngắn ("làm ổn áp", "ok lắm"); `NEU` nếu đi kèm ý trung tính ("ổn, không có gì đặc biệt"); chốt bằng danh sách ví dụ |
| O3 | Ranh giới PRICE `NEG`/`NEU` cho "hơi cao so với mặt bằng", "nhỉnh hơn" | Có hướng chê rõ ("hơi cao", "nhỉnh") → `NEG`; chỉ mô tả thay đổi mà không đánh giá ("tăng nhẹ") → `NEU` |
| O4 | Review so sánh các lần ("lần trước đẹp, lần này tệ") | Gán theo trải nghiệm **lần đang review**; không rõ lần nào → kiểm duyệt |
| O5 | Review tiếng Anh hoặc trộn ngôn ngữ | Gán theo nghĩa, bật cờ ngôn ngữ, báo cáo thành nhóm riêng. Lưu ý: E1 chỉ được train trên tiếng Việt |
| O6 | Vệ sinh **dụng cụ** có ảnh hưởng an toàn (dùng lại bát thuốc nhuộm bẩn) | Hiện tính là vệ sinh tiệm → `NOT_MENTIONED`; cần xác nhận có nên xếp vào SQ hay không |
| O7 | Spam, quảng cáo: loại hay giữ? | Quy tắc loại phải chốt trước khi lấy mẫu |

---

## 18. Khác biệt với các taxonomy khác (chỉ ghi nhận, không chuyển đổi)

| Nguồn | Taxonomy | Khác `beauty-4-v1` ở đâu |
|---|---|---|
| Seed cũ `glowme-seed-2026.10-v1` | 11 category: `SERVICE#QUALITY`, `STAFF#SKILL`, `SCHEDULING#WAITING_TIME` (gồm cả làm nhanh/chậm), `SCHEDULING#BOOKING`… | STAFF#SKILL đã gộp vào SQ; WAITING_TIME rộng hơn WAIT_TIME |
| Bộ demo GlowMe 02/11 | 12 category đề xuất: `RESULT#QUALITY`, `STAFF#SKILL`, `CONSULT#ADVICE`, `SCHEDULE#WAITING`… (nhãn NOT-GOLD) | Không tương đương; **không** dùng làm nhãn chuẩn 4 khía cạnh |
| VLSP 2018 | `ENTITY#ATTRIBUTE` cho khách sạn/nhà hàng; trái chiều cùng khía cạnh gán `neutral` | Khác miền, khác quy ước trái chiều |

---

## 19. Checklist trước khi nộp một review

- [ ] Đã đọc toàn bộ review, kể cả vế sau "nhưng" và câu kết.
- [ ] Đủ 4 ô, mỗi ô thuộc {NOT_MENTIONED, POS, NEG, NEU}, hoặc để trống kèm mã kiểm duyệt.
- [ ] Tay nghề nằm ở SQ, tư vấn và thái độ nằm ở SA.
- [ ] Thời gian làm dịch vụ không bị gán vào WAIT_TIME.
- [ ] Chỉ nêu giá → PRICE `NEU`; chỉ nêu tên dịch vụ → SQ `NOT_MENTIONED`.
- [ ] Không dùng số sao, không xem dự đoán model, không xem nhãn của người khác.
- [ ] Trường hợp trái chiều cùng khía cạnh đã bật `mixed_same_aspect`, chưa tự gán.
- [ ] Đã ghi `guideline_version = v1`.
