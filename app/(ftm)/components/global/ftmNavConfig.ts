/**
 * FTM side-menu configuration. Visibility remains controlled by
 * getAllowedNavPaths(role) in lib/permissions.ts.
 */
export type FtmNavChild = { label: string; path: string; description: string };
export type FtmNavItem = {
  key: string;
  label: string;
  path: string;
  icon: string;
  children?: FtmNavChild[];
};
export type FtmNavGroup = { title: string; items: FtmNavItem[] };

export const FTM_NAV_GROUPS: FtmNavGroup[] = [
  {
    title: "Operations",
    items: [
      { key: "ops", label: "Operations Center", path: "/dashboard", icon: "dashboard" },
      {
        key: "alerts",
        label: "Alerts",
        path: "/alerts",
        icon: "notifications",
        children: [
          { label: "Active Alerts", path: "/alerts?tab=active", description: "Review current operational alerts." },
          { label: "Maintenance Notifications", path: "/alerts?tab=maintenance", description: "Review maintenance notices." },
          { label: "Safety Events", path: "/alerts?tab=safety", description: "Inspect recent safety events." },
          { label: "System History", path: "/alerts?tab=history", description: "Review historical system events." },
        ],
      },
    ],
  },
  {
    title: "Freight Operations & Shipment Execution",
    items: [
      {
        key: "vrds",
        label: "VRDS Dispatch",
        path: "/vrds/dashboard",
        icon: "local_shipping",
        children: [
          { label: "Dashboard", path: "/vrds/dashboard", description: "Live dispatch overview." },
          { label: "Supply Operations", path: "/vrds/supply-operations", description: "Review department delivery requests, organize deliveries, and manage supply manifests." },
          { label: "Parcel Operations", path: "/vrds/parcels", description: "Review parcel delivery requests, organize parcel shipments, and plan delivery routes." },
          { label: "Active Deliveries", path: "/vrds/missions", description: "Assign drivers and vehicles to planned routes and track active deliveries." },
          { label: "Branches & Locations", path: "/vrds/branches", description: "Manage centralized branches, buildings, floors, and GPS coordinates." },
          { label: "History", path: "/vrds/history", description: "Review completed deliveries." },
        ],
      },
    ],
  },
  {
    title: "Fleet & Transportation",
    items: [
      { key: "route-planning", label: "Route Planning & Optimization", path: "/vrds/route-planning", icon: "route" },
      {
        key: "fvm",
        label: "Fleet (FVM)",
        path: "/fvm",
        icon: "directions_car",
        children: [
          { label: "Fleet Overview", path: "/fvm", description: "View fleet status." },
          { label: "Cargo Monitoring", path: "/fvm/cargo", description: "Inspect recorded vehicle cargo loads, manifests, and delivery progress." },
          { label: "Inventory", path: "/fvm/inventory", description: "Browse vehicles and assets." },
          { label: "Analytics", path: "/fvm/analytics", description: "Inspect fleet analytics." },
          { label: "Maintenance", path: "/fvm/maintenance", description: "Manage service schedules." },
          { label: "Supply Management", path: "/fvm/supplies", description: "Request supplies from Supply Chain and track FTM supply requests and delivery status." },
        ],
      },
      {
        key: "driver",
        label: "Driver Performance",
        path: "/driver/overview",
        icon: "group",
        children: [
          { label: "Overview", path: "/driver/overview", description: "Monitor driver performance." },
          { label: "Performance", path: "/driver/performance", description: "Monitor operational delivery performance, POD-verified completions, workload, and trends." },
          { label: "Safety Scores", path: "/driver/safety", description: "Review safety signals." },
          { label: "Leaderboard", path: "/driver/leaderboard", description: "Compare driver rankings." },
        ],
      },
    ],
  },
  {
    title: "Fuel & Finance",
    items: [
      {
        key: "fuel",
        label: "Fuel Management",
        path: "/fuel",
        icon: "local_gas_station",
        children: [
          { label: "Fuel Overview", path: "/fuel", description: "See current fuel health." },
          { label: "Consumption", path: "/fuel/consumption", description: "Track consumption patterns." },
          { label: "Efficiency", path: "/fuel/efficiency", description: "Measure fleet efficiency." },
          { label: "Refueling Log", path: "/fuel/refueling-log", description: "Review refueling records." },
        ],
      },
      {
        key: "gallery",
        label: "Gallery",
        path: "/fuel/receipts",
        icon: "photo_library",
        children: [
          { label: "Receipt Gallery", path: "/fuel/receipts", description: "Browse driver expense receipts." },
          { label: "Fuel Photo Log", path: "/fuel/photo-log", description: "Review recent image submissions." },
          { label: "Proof of Pickup", path: "/fuel/proof-pickup", description: "Verify pickup confirmations and image proof." },
          { label: "Destination Gallery", path: "/fuel/destination-gallery", description: "Review destination photo submissions." },
          { label: "Parcel History", path: "/fuel/parcel-history", description: "Review parcel status and movement history." },
        ],
      },
      { key: "cost", label: "Cost Analysis", path: "/cost", icon: "payments" },
    ],
  },
];

/** Strip the query string so "/alerts?tab=active" can be checked against allowed paths. */
export const basePath = (path: string) => path.split("?")[0];
