# Zalo Bot trợ lý LTHNShop

Máy chủ nhỏ (Node.js, không cần thư viện ngoài) nhận tin nhắn từ Zalo Bot qua Webhook, đọc dữ liệu LTHNShop bằng một tài khoản nhân viên riêng, rồi trả lời.

## Gõ tự nhiên

Không cần dấu "/" hay tên lệnh, có dấu hoặc không dấu đều được: `sửa chữa`, `thi công`, `online` (= tongquan …), `tổng quan`, `việc của tôi`, `việc của Đạt`, `hôm nay`, `nhân viên`, `nhắc việc`, `chưa cập nhật`, `tồn kho <tên>`, `khách <tên>`, `xem phiếu SC0016`, `tạo phiếu sửa chữa` / `nhận máy`, `tạo việc online`, `tạo việc`, `hướng dẫn`.

## Bot làm được gì (giai đoạn 1, chỉ đọc)

| Lệnh | Kết quả |
|---|---|
| `/viec` | Phiếu sửa chữa và công việc thi công đang mở của tôi |
| `/viec NV0012` | Việc của nhân viên khác (chỉ Quản lý, Tổng quản, Chủ tiệm) |
| `/homnay` | Việc đến hạn hôm nay và quá hạn (quản lý thấy toàn cửa hàng) |
| `/tongquan` (`tongquan thicong` / `suachua` / `online` để lọc) | Mọi job và phiếu sửa đang mở, mỗi việc 3 dòng: mã, tên, trạng thái, người phụ trách, hạn; khách hàng (tên, SĐT); cập nhật mới nhất (giờ, người, nội dung); việc mới cập nhật lên trước |
| `/phieu SC0016` hoặc nhắn `SC0016` | Chi tiết phiếu, khách, người phụ trách, 3 bước lịch sử gần nhất |
| `/khach 0912345678` hoặc nhắn SĐT | Thông tin khách và các phiếu gần nhất |
| `/ton ram 16gb` | Tồn kho và giá (không dấu cũng tìm được) |
| `/nhac` | Xem ngay bản nhắc việc chưa hoàn thành |
| `/nhanvien` | Danh sách nhân viên đang hoạt động: mã NV, tên, SĐT, vai trò, tên đăng nhập. `/nhanvien tuấn` để lọc, `/nhanvien tất cả` (quản lý) gồm cả người đã nghỉ |
| `capnhat SC0030 <nội dung>` | Cập nhật tình hình phiếu sửa chữa / job trên LTHNShop (như nút "Cập nhật tình hình" trên web). Bỏ nội dung thì bot hỏi. Người phụ trách, người hỗ trợ và quản lý được cập nhật; phiếu đã đóng thì không |
| `/taojob` | Tạo công việc thi công mới (xem mục bên dưới) |
| `lich lam hom nay` | Lịch làm cả ngày (cả ngày / chỉ sáng / chỉ chiều / trực tối / nghỉ) |
| `lich lam sang nay`, `lich lam chieu nay`, `truc toi hom nay` | Ai làm buổi đó; thay `hom nay` bằng `mai` hoặc `12/12` |
| `taojob suachua` | Tạo phiếu sửa chữa (nhận máy tại cửa hàng) |
| `taojob online` | Tạo việc online (hỗ trợ từ xa) |
| `/id` | Hiện Zalo ID để quản lý cấp quyền |

Người chưa được liên kết chỉ nhận lời chào kèm Zalo ID của họ, không xem được dữ liệu. Nhân viên "Ngừng hoạt động" bị chặn.

## Tạo job (công việc thi công) qua Zalo

**Cách 1: một tin nhắn, ghi lần lượt theo thứ tự, không cần tiêu đề.** Dòng nào bỏ trống thì ghi dấu `-`, có thể dừng sau dòng 3:

```
/taojob
Lắp camera 4 mắt            ← 1. Tên công việc *
0912345678 Anh Nam          ← 2. Khách hàng (SĐT, tên) *
12 Nguyễn Trãi              ← 3. Địa chỉ thi công *
Lắp đặt                     ← 4. Loại việc
-                           ← 5. Ưu tiên (bỏ trống = Trung bình)
mai 9h                      ← 6. Giờ hẹn
Đạt                         ← 7. Trưởng nhóm
Tuấn, NV0012                ← 8. Người hỗ trợ
1.5tr                       ← 9. Báo giá
mang thêm dây mạng          ← 10. Ghi chú (các dòng sau cũng vào ghi chú)
```

**Cách 2: nhắn `/taojob` trống**, bot hỏi lần lượt từng thông tin. Trả lời `-` để bỏ qua, `XONG` để tạo luôn khi đã đủ thông tin bắt buộc, `HỦY` để dừng. Sau khi nhập SĐT, bot hiện thông tin khách (mã, tên, địa chỉ, phiếu gần nhất) để xác nhận; nhắn `SAI` để nhập lại khách.

**Phiếu sửa chữa** (`taojob suachua`), thứ tự: Thiết bị*, Khách*, Lỗi khách báo*, Loại phiếu (Sửa tính phí / Kiểm tra), Kỹ thuật viên, Hẹn trả, Ngoại quan, Phụ kiện, Serial, Ghi chú. Phiếu bảo hành vẫn tạo trên web.

**Việc online** (`taojob online`), thứ tự: Tên*, Khách*, Kênh hỗ trợ, Loại việc, Ưu tiên, Giờ hẹn, Phụ trách, Người hỗ trợ, Báo giá, Ghi chú.

Cách ghi có tiêu đề (`Tên: …`, `Khách: …`) vẫn dùng được.

Thông tin nào bot chưa hiểu (sai tên nhân viên, giờ hẹn, báo giá…), bot hỏi lại đúng dòng đó và giữ nguyên các dòng đúng. Trong nhóm Zalo, phần "@Tên bot" ở đầu tin được tự bỏ qua (đặt `BOT_DISPLAY_NAME` nếu đổi tên bot).

- Bắt buộc: Tên, Khách, Địa chỉ (bỏ trống Địa chỉ thì lấy địa chỉ của khách có sẵn).
- Khách tìm theo SĐT; SĐT chưa có thì bot tạo khách mới.
- Nhân viên ghi bằng tên, tên đăng nhập hoặc mã NV; trùng tên bot sẽ hỏi lại.
- Bot gửi bản xem trước, nhắn **OK** mới tạo, **HỦY** để bỏ. Bản nháp hết hạn sau 15 phút.
- Chỉ Quản lý, Tổng quản, Chủ tiệm được tạo (đổi bằng biến `JOB_CREATOR_ROLES`). Ghi chú job có dòng "Tạo qua Zalo Bot bởi …".

## Tự động nhắc việc chưa hoàn thành

Vào 8h, 14h và 17h (giờ VN), bot gửi cho từng người đã liên kết:
- Việc **quá hạn** và việc **đến hạn hôm nay** của họ (phiếu sửa chữa và công việc thi công), kèm số việc đang mở khác.
- Quản lý, Tổng quản, Chủ tiệm nhận thêm danh sách việc quá hạn của nhân viên khác.
- Ai không còn việc chưa hoàn thành thì không nhận tin.

Đổi giờ: sửa biến `REMIND_HOURS` trên Render **và** dòng `cron` trong `.github/workflows/nhac-viec.yml` (giờ UTC = giờ VN − 7). Render gói Free ngủ khi không dùng, nên GitHub Actions gọi `/cron/remind` để đánh thức bot đúng giờ. Mỗi khung giờ chỉ gửi một lần, gọi thêm cũng không gửi lặp. Lưu ý GitHub tự tắt lịch chạy nếu kho không có thay đổi nào trong 60 ngày; khi đó vào tab Actions bấm bật lại. Mỗi tin nhắc tính vào hạn mức tin nhắn hằng tháng của bot.

### Nhắc nhóm các việc chưa cập nhật

Bot nhắn vào **một nhóm Zalo** danh sách việc thi công, online và máy sửa chữa đang mở mà **quá 8 tiếng chưa có cập nhật tình hình**, lúc 9h và 17h hằng ngày.

1. Thêm bot vào nhóm Zalo của tiệm.
2. Quản lý gõ trong nhóm: `@Bot Notification LaptopHN nhomnhac`. Bot trả lời "Đã đặt nhóm này…".
3. Nếu chưa có `RENDER_API_KEY`, thêm biến `REMIND_GROUP_ID` (bot báo giá trị) trên Render để giữ sau khi khởi động lại.

Lệnh: `chuacapnhat` xem ngay danh sách, `nhomnhac tat` tắt. Biến: `STALE_HOURS` (mặc định 8), `STALE_CHECK_HOURS` (mặc định `9,17`, phải nằm trong giờ cron của GitHub Actions).

## Triển khai trên Render (khoảng 15 phút)

1. **Tạo tài khoản nhân viên cho bot trong LTHNShop**: tên "Zalo Bot", vai trò Quản lý (để đọc được toàn bộ phiếu). Ghi lại SĐT đăng nhập và mật khẩu.
2. **Đưa mã nguồn lên GitHub**: tạo kho riêng tư (private), tải toàn bộ thư mục này lên. Không tải file `.env`.
3. **Tạo Web Service trên Render** (render.com): New → Web Service → chọn kho vừa tạo.
   - Region: Singapore. Runtime: Node. Build command: để trống. Start command: `npm start`.
   - Environment: thêm các biến trong `.env.example` (`ZALO_BOT_TOKEN`, `WEBHOOK_SECRET`, `LTHN_USERNAME`, `LTHN_PASSWORD`, `ZALO_USERS`…).
4. **Đăng ký Webhook với Zalo**: bot tự đăng ký khi khởi động (dùng địa chỉ Render cấp sẵn, hoặc `PUBLIC_URL` nếu có). Trong tab Logs sẽ thấy dòng "Đã đăng ký Webhook". Đặt `AUTO_SET_WEBHOOK=false` để tắt.
5. **Liên kết nhân viên ngay trong Zalo**:
   - Nhân viên nhắn bất kỳ tin nào cho bot (tốt nhất là SĐT đã đăng ký trên LTHNShop). Bot gửi cho quản lý tin "Yêu cầu dùng bot … mã 1234".
   - Quản lý nhắn `/gan 1234` (nếu bot đã đoán đúng người qua SĐT) hoặc `/gan 1234 NV0012` / `/gan 1234 tên`. Xong, nhân viên dùng được ngay.
   - `/lienket` xem ai đã liên kết và yêu cầu đang chờ; `/bogan NV0012` bỏ liên kết.
   - Để liên kết không mất khi bot khởi động lại, thêm biến `RENDER_API_KEY` (Render → Account Settings → API Keys → Create API Key). Bot tự ghi lại `ZALO_USERS` qua Render API. Thiếu biến này, bot sẽ gửi chuỗi để anh tự dán vào `ZALO_USERS`.

Lưu ý gói miễn phí của Render ngủ sau 15 phút không có truy cập, tin nhắn đầu tiên có thể chậm khoảng 1 phút hoặc bị lỡ. Để bot luôn sẵn sàng nên dùng gói Starter (7 USD/tháng) hoặc Railway.

## Chạy thử trên máy

```bash
cp .env.example .env   # điền giá trị
node --env-file=.env src/server.js
npm test               # 13 bài kiểm thử với dữ liệu giả lập
```

Khi chạy trên máy cần đường hầm HTTPS (ngrok, Cloudflare Tunnel) rồi `node --env-file=.env src/server.js set-webhook https://<địa-chỉ-tunnel>/webhook`.

## Bảo mật

- Token, secret và mật khẩu chỉ nằm trong biến môi trường, không ghi vào mã nguồn.
- Mọi request Webhook phải có header `X-Bot-Api-Secret-Token` đúng, nếu không bị từ chối (401).
- Bot chỉ ghi vào LTHNShop khi tạo job (sau khi nhắn OK) và khi cập nhật tình hình (nội dung lưu kèm tên người cập nhật), ngoài ra chỉ đọc.

## Cấu trúc

- `src/server.js` — máy chủ Webhook, liên kết người dùng, lệnh quản trị webhook
- `src/commands.js` — xử lý lệnh
- `src/lthn.js` — đăng nhập và đọc dữ liệu LTHNShop (cache 60 giây)
- `src/zalo.js` — gọi Zalo Bot API
