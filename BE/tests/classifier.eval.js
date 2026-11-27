// Offline evaluation of the subject classifier on a hand-labelled sample of 30 questions.
// Each question is checked (a) under its correct subject and (b) under a clearly wrong subject.
import { checkSubject } from "../subjectClassifier.js";
const S = [
  ["Toán học", "Tính đạo hàm của hàm số y = x^3 - 3x^2 + 2 và lập bảng biến thiên"],
  ["Toán học", "Giải phương trình bậc hai x^2 - 5x + 6 = 0 bằng công thức nghiệm"],
  ["Toán học", "Tính tích phân từ 0 đến 1 của x nhân e mũ x"],
  ["Toán học", "Cho tam giác ABC vuông tại A, tính độ dài đường cao"],
  ["Toán học", "Tìm giới hạn của dãy số un = (2n+1)/(n-3)"],
  ["Lập trình", "Vòng lặp for trong Java bị lỗi NullPointerException khi duyệt mảng"],
  ["Lập trình", "Cách dùng useEffect trong React để gọi API một lần"],
  ["Lập trình", "Con trỏ trong C++ khác tham chiếu như thế nào"],
  ["Lập trình", "Viết hàm đệ quy Python tính số Fibonacci"],
  ["Cơ sở dữ liệu", "Câu lệnh SQL JOIN ba bảng và GROUP BY theo khoá chính"],
  ["Vật lý", "Một vật rơi tự do từ độ cao 20m, tính vận tốc khi chạm đất, g = 10 m/s2"],
  ["Vật lý", "Định luật Ohm cho đoạn mạch có điện trở mắc nối tiếp"],
  ["Vật lý", "Tính bước sóng của sóng cơ có tần số 50 Hz"],
  ["Hoá học", "Cân bằng phương trình phản ứng oxi hoá khử giữa Fe và HNO3"],
  ["Hoá học", "Tính nồng độ mol của dung dịch NaOH sau khi pha loãng"],
  ["Hoá học", "Liên kết ion và liên kết cộng hoá trị khác nhau thế nào"],
  ["Sinh học", "Quá trình nguyên phân gồm mấy kỳ, nhiễm sắc thể thay đổi ra sao"],
  ["Sinh học", "Giải thích quy luật phân li của Menđen với phép lai một cặp tính trạng"],
  ["Sinh học", "Vai trò của ADN và ARN trong tổng hợp protein"],
  ["Ngữ văn", "Phân tích hình tượng người lái đò trong tùy bút Người lái đò sông Đà"],
  ["Ngữ văn", "Nêu biện pháp tu từ ẩn dụ trong bài thơ Sóng của Xuân Quỳnh"],
  ["Ngữ văn", "Viết đoạn văn nghị luận xã hội về lòng biết ơn"],
  ["Lịch sử", "Nguyên nhân thắng lợi của chiến dịch Điện Biên Phủ năm 1954"],
  ["Lịch sử", "Ý nghĩa của Cách mạng tháng Tám năm 1945"],
  ["Địa lý", "Đặc điểm khí hậu nhiệt đới gió mùa của Việt Nam"],
  ["Tiếng Anh", "Khi nào dùng thì hiện tại hoàn thành thay vì quá khứ đơn"],
  ["Tiếng Anh", "Phân biệt câu bị động và câu chủ động trong tiếng Anh"],
  ["Kinh tế", "Cung cầu thay đổi thì giá cân bằng thị trường thay đổi thế nào"],
  ["Kinh tế", "Lạm phát ảnh hưởng đến lãi suất ngân hàng ra sao"],
  ["Triết học Mác – Lênin", "Quy luật lượng chất trong phép biện chứng duy vật"],
];
const WRONG = { "Toán học": "Ngữ văn", "Lập trình": "Lịch sử", "Cơ sở dữ liệu": "Sinh học", "Vật lý": "Ngữ văn", "Hoá học": "Lịch sử",
  "Sinh học": "Tiếng Anh", "Ngữ văn": "Toán học", "Lịch sử": "Hoá học", "Địa lý": "Lập trình", "Tiếng Anh": "Vật lý", "Kinh tế": "Sinh học",
  "Triết học Mác – Lênin": "Toán học" };
let fp = 0, tp = 0; const misses = [], falseAlarms = [];
const t0 = performance.now();
for (const [subj, q] of S) {
  if (!checkSubject(q, subj).ok) { fp++; falseAlarms.push(q); }
  if (!checkSubject(q, WRONG[subj]).ok) tp++; else misses.push(`${q} (posted under ${WRONG[subj]})`);
}
const ms = (performance.now() - t0) / (S.length * 2);
console.log(JSON.stringify({ n: S.length, falseAlarms: fp, detected: tp, recall: tp / S.length, falseAlarmRate: fp / S.length, avgMs: ms.toFixed(3), misses, falseAlarmsList: falseAlarms }, null, 1));
