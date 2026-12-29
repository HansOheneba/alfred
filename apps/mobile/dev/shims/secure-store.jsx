export const AFTER_FIRST_UNLOCK = 0;
export const getItemAsync = async (key) => localStorage.getItem(key);
export const setItemAsync = async (key, value) => localStorage.setItem(key, value);
export const deleteItemAsync = async (key) => localStorage.removeItem(key);
