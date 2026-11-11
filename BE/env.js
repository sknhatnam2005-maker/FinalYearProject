import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// Nạp BE/.env theo vị trí file này (không phụ thuộc thư mục đang đứng khi chạy),
// để "npm start" ở thư mục gốc lẫn "npm run dev" trong BE đều đọc đúng.
// Phải được import đầu tiên trong server.js: các module khác đọc process.env ngay lúc nạp.
// Trên host (Render...) biến môi trường đặt ở dashboard; file .env không có thì bỏ qua.
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), ".env"), quiet: true });
