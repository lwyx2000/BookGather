export interface SideMenuItem {
  name: string;
  icon: string;
  mode: string;
  /** 仅管理员可见：导入、回收站、汇总、转换记录、用户与阅读管理 */
  adminOnly?: boolean;
}

export const sideMenu: SideMenuItem[] = [
  {
    name: "Ebooks",
    icon: "single-page",
    mode: "ebooks",
  },
  {
    name: "Physical Books",
    icon: "bookshelf",
    mode: "physical",
    adminOnly: true,
  },
  {
    name: "Recycle Bin",
    icon: "trash-line",
    mode: "recycle",
    adminOnly: true,
  },
  {
    name: "Summary",
    icon: "grid",
    mode: "summary",
    adminOnly: true,
  },
  {
    name: "转换记录",
    icon: "internet",
    mode: "conversions",
    adminOnly: true,
  },
  {
    name: "用户管理",
    icon: "bookshelf",
    mode: "users",
    adminOnly: true,
  },
  {
    name: "阅读记录",
    icon: "idea",
    mode: "user-reading",
    adminOnly: true,
  },
  {
    name: "Kindle",
    icon: "internet",
    mode: "kindle",
    adminOnly: true,
  },
  {
    name: "Guide",
    icon: "idea",
    mode: "guide",
    adminOnly: true,
  },
  {
    name: "Me",
    icon: "setting",
    mode: "me",
  },
];

export function visibleSideMenu(isAdmin: boolean) {
  return isAdmin ? sideMenu : sideMenu.filter((item) => !item.adminOnly);
}
