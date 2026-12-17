"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  CalendarCheck,
  ChartColumn,
  Languages,
  LayoutDashboard,
  ListChecks,
  UserRound,
  Settings,
} from "lucide-react";

import {
  useLanguage,
  LANGUAGE_OPTIONS,
  type Language,
  type TranslationKey,
} from "@/components/language-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { isProfileNavActive } from "@/lib/profile-route";

const NAV_ITEMS: ReadonlyArray<{
  titleKey: TranslationKey;
  href: string;
  icon: typeof LayoutDashboard;
}> = [
  { titleKey: "nav.dashboard", href: "/", icon: LayoutDashboard },
  { titleKey: "nav.habits", href: "/habits", icon: ListChecks },
  { titleKey: "nav.analytics", href: "/analytics", icon: ChartColumn },
  { titleKey: "nav.profile", href: "/profile", icon: UserRound },
  { titleKey: "nav.settings", href: "/settings", icon: Settings },
];

export function AppSidebar({ version }: { version: string }) {
  const pathname = usePathname();
  const { language, setLanguage, t } = useLanguage();

  return (
    <Sidebar collapsible="icon" className="glass-sidebar">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <div className="glass-panel glass-panel-strong flex size-8 shrink-0 items-center justify-center rounded-xl">
            <CalendarCheck className="size-4 text-primary-text" />
          </div>
          <span className="truncate text-sm font-semibold group-data-[collapsible=icon]:hidden">
            {t("app.name")}
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.menu")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => {
                const title = t(item.titleKey);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={
                        item.href === "/"
                          ? pathname === "/"
                          : item.href === "/profile"
                            ? isProfileNavActive(pathname, item.href)
                          : pathname.startsWith(item.href)
                      }
                      tooltip={title}
                      className="rounded-xl"
                    >
                      <Link href={item.href}>
                        <item.icon />
                        <span>{title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="px-1 group-data-[collapsible=icon]:hidden">
          <Select
            value={language}
            onValueChange={(value) => setLanguage(value as Language)}
          >
            <SelectTrigger aria-label={t("nav.language")} className="w-full">
              <Languages className="size-4" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGE_OPTIONS.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="px-2 pb-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
          {t("app.name")} {version}
        </p>
      </SidebarFooter>
    </Sidebar>
  );
}
