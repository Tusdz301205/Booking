# SePay Test Mode

Luồng thanh toán Live đã được gỡ. Không tạo QR chuyển tiền thật, không nhận webhook Live và không cấu hình SePay riêng cho salon.

Xem [hướng dẫn cấu hình và kịch bản demo](DEMO_PAYMENTS.md). Các biến nhận tiền hiện tại là `SEPAY_TEST_WALLET_*` trong `.env` backend. Webhook duy nhất: `/api/v1/payments/sepay/wallet/test/webhook`.

Các bản ghi LIVE_LAB cũ vẫn được giữ để tra cứu, tách biệt khỏi số dư DEMO. Không xóa hoặc chuyển đổi dữ liệu giao dịch lịch sử.
