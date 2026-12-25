import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
export const views = [
  "Dashboard",
  "Đơn hàng",
  "Đơn đã hủy",
  "Sản phẩm",
  "Nhập hàng",
  "Tồn kho",
  "Vận chuyển COD",
  "Chi phí phát sinh",
  "BC ADS",
  "Mẫu tin nhắn",
] as const;
export type View = (typeof views)[number];
export type Toast = {
  text: string;
  error: boolean;
  dialogId?: string;
};
const slice = createSlice({
  name: "ui",
  initialState: {
    view: "Dashboard" as View,
    toast: null as Toast | null,
    toastVersion: 0,
  },
  reducers: {
    navigate(state, action: PayloadAction<View>) {
      state.view = action.payload;
    },
    notify(state, action: PayloadAction<Toast | null>) {
      state.toast = action.payload;
      if (action.payload) state.toastVersion++;
    },
  },
});
export const { navigate, notify } = slice.actions;
export const store = configureStore({ reducer: { ui: slice.reducer } });
export type State = ReturnType<typeof store.getState>;
