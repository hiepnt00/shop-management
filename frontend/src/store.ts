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
const slice = createSlice({
  name: "ui",
  initialState: {
    view: "Dashboard" as View,
    toast: null as { text: string; error: boolean } | null,
  },
  reducers: {
    navigate(state, action: PayloadAction<View>) {
      state.view = action.payload;
    },
    notify(
      state,
      action: PayloadAction<{ text: string; error: boolean } | null>,
    ) {
      state.toast = action.payload;
    },
  },
});
export const { navigate, notify } = slice.actions;
export const store = configureStore({ reducer: { ui: slice.reducer } });
export type State = ReturnType<typeof store.getState>;
