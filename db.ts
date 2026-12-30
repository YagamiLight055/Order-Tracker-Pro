import { Dexie, type Table } from 'dexie';

export interface Order {
  id?: number;

  // User Requested Columns (1-24)
  "Plant"?: string;
  "Invoice Number"?: string;
  "INV DATE"?: number;
  "SALES ORDER": string;
  "SO DATE": number;
  "CUSTOMER": string;
  "MATERIAL": string;
  "Material Description"?: string;
  "ITEM QTY": number;
  "DELIVERY"?: string;
  "DEL DATE"?: number;
  "DEL QTY"?: number;
  "Ship To Party"?: string;
  "Ship to Party Name"?: string;
  "Ship to Party Destination"?: string;
  "Payer"?: string;
  "Value of Part ordered"?: number;
  "Order type"?: string;
  "GC L/R No"?: string;
  "LR Date"?: number;
  "Road Permit"?: string;
  "Truck No"?: string;

  // Required app fields
  status: string;
  createdAt: number;
  updatedAt: number;
  note?: string;
  attachments?: string[];
  reasonForRejection?: string;
  customerName: string;
  customerCity: string;
}

export interface MasterItem {
  id?: number;
  name: string;
}

export class OrderTrackerDB extends Dexie {
  orders!: Table<Order>;
  customersMaster!: Table<MasterItem>;
  citiesMaster!: Table<MasterItem>;
  materialsMaster!: Table<MasterItem>;

  constructor() {
    super('OrderTrackerDB');

    this.version(19).stores({
      orders: '++id, customerName, customerCity, status, createdAt, updatedAt',
      shipments: '++id, reference, dispatchDate, createdAt',
      customersMaster: '++id, &name',
      citiesMaster: '++id, &name',
      materialsMaster: '++id, &name'
    });

    this.version(20).stores({
      orders: '++id, customerName, customerCity, status, createdAt, updatedAt',
      shipments: null,
      customersMaster: '++id, &name',
      citiesMaster: '++id, &name',
      materialsMaster: '++id, &name'
    });
  }
}

export const db = new OrderTrackerDB();
