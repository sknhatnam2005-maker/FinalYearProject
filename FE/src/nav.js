// Điều hướng toàn cục: bấm avatar / tên ở bất kỳ đâu → mở trang cá nhân (App lắng nghe sự kiện này)
export const OPEN_PERSON_EVENT = "gochoc:open-person";

export const goToPerson = (user) => {
  if (!user || !(user._id || user.id || user.handle)) return;
  window.dispatchEvent(new CustomEvent(OPEN_PERSON_EVENT, { detail: user }));
};
