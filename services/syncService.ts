import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabase: SupabaseClient | null = null;

const SYNC_CONFIG_KEY = 'order_tracker_supabase_config';

interface SyncConfig {
  url: string;
  publishableKey: string;
}

export const getSyncConfig = (): SyncConfig | null => {
  const data = localStorage.getItem(SYNC_CONFIG_KEY);
  return data ? JSON.parse(data) : null;
};

export const saveSyncConfig = (config: SyncConfig) => {
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  supabase = createClient(config.url, config.publishableKey);
};

export const initSupabase = () => {
  const config = getSyncConfig();
  if (config && !supabase) {
    try {
      supabase = createClient(config.url, config.publishableKey);
    } catch (e) {
      console.error("Supabase Init Failed", e);
      return null;
    }
  }
  return supabase;
};

export const clearSupabaseData = async () => {
  const client = initSupabase();
  if (!client) throw new Error("Supabase not configured.");

  const { error } = await client.from('orders').delete().gt('id', 0);
  if (error) throw error;
};

/**
 * Inserts monthly Order CSV rows directly into Supabase without UUID matching.
 */
export const importCsvToSupabase = async (data: any[]) => {
  const client = initSupabase();
  if (!client) throw new Error("Cloud Datastore not configured.");

  const nowIso = new Date().toISOString();

  const parseToIsoDate = (val: any) => {
    if (val === null || val === undefined) return null;
    const raw = typeof val === 'string' ? val.trim() : val;
    if (raw === '' || raw === '.') return null;
    let d: Date;
    if (typeof raw === 'string') {
      if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(raw)) {
        const [day, month, year] = raw.split('.').map(Number);
        d = new Date(year, month - 1, day, 12, 0, 0);
      } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(raw)) {
        const [p1, p2, year] = raw.split('/').map(Number);
        const isDayFirst = p1 > 12;
        const month = isDayFirst ? p2 : p1;
        const day = isDayFirst ? p1 : p2;
        d = new Date(year, month - 1, day, 12, 0, 0);
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        d = new Date(`${raw}T12:00:00`);
      } else {
        d = new Date(isNaN(Number(raw)) ? raw : Number(raw));
      }
    } else {
      d = new Date(Number(raw));
    }
    if (isNaN(d.getTime())) return null;
    return d.toISOString().split('T')[0];
  };

  const parseToIsoTimestamp = (val: any) => {
    const isoDate = parseToIsoDate(val);
    return isoDate ? new Date(`${isoDate}T12:00:00`).toISOString() : null;
  };

  const clean = (val: any) => {
    const s = val === null || val === undefined ? '' : String(val).replace(/^\uFEFF/, '').trim();
    return s === '.' ? '' : s;
  };

  const parseNum = (val: any) => {
    if (val === null || val === undefined) return 0;
    const cleaned = String(val).replace(/,/g, '').trim();
    if (!cleaned || cleaned === '.') return 0;
    const n = Number(cleaned);
    return isNaN(n) ? 0 : n;
  };

  const payload = data.map(o => {
    const map = new Map<string, any>();
    if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        map.set(k.replace(/^\uFEFF/, '').trim().toLowerCase(), v);
      }
    }
    const pick = (...keys: string[]) => {
      for (const k of keys) {
        const v = map.get(k.toLowerCase());
        if (v !== undefined && v !== null && String(v).trim() !== '') return v;
      }
      return undefined;
    };

    const shipToName = clean(pick('Ship to Party Name', 'shipToPartyName', 'ship_to_party_name'));
    const shipToDest = clean(pick('Ship to Party Destination', 'Destination', 'shipToPartyDestination', 'ship_to_party_destination'));
    const shipToCode = clean(pick('Ship To Party', 'shipToParty', 'ship_to_party'));
    const customerCode = clean(pick('CUSTOMER', 'customer'));
    const rawAttachments = pick('attachments');

    return {
      plant: clean(pick('Plant', 'plant')),
      invoice_number: clean(pick('Invoice Number', 'invoiceNumber', 'invoice_number')),
      inv_date: parseToIsoDate(pick('INV DATE', 'invDate', 'inv_date')),
      reason_for_rejection: clean(pick('Reason for rejection', 'reasonForRejection', 'reason_for_rejection')),
      sales_order: clean(pick('SALES ORDER', 'salesOrder', 'sales_order', 'orderNo')),
      so_date: parseToIsoDate(pick('SO DATE', 'soDate', 'so_date', 'orderDate')),
      customer: customerCode,
      customer_name: shipToName || clean(pick('Customer Name', 'customerName', 'customer_name')) || shipToCode || customerCode,
      customer_city: shipToDest || clean(pick('Customer City', 'customerCity', 'customer_city')),
      material: clean(pick('MATERIAL', 'material')),
      material_description: clean(pick('Material Description', 'materialDescription', 'material_description')),
      item_qty: parseNum(pick('ITEM QTY', 'itemQty', 'item_qty', 'qty')),
      delivery: clean(pick('DELIVERY', 'delivery')),
      del_date: parseToIsoDate(pick('DEL DATE', 'delDate', 'del_date')),
      del_qty: parseNum(pick('DEL QTY', 'delQty', 'del_qty')),
      ship_to_party: shipToCode,
      ship_to_party_name: shipToName,
      ship_to_party_destination: shipToDest,
      payer: clean(pick('Payer', 'payer')),
      value_part_ordered: parseNum(pick('Value of Part ordered', 'Value Ordered', 'valuePartOrdered', 'value_part_ordered')),
      order_type: clean(pick('Order type', 'orderType', 'order_type')),
      gc_lr_no: clean(pick('GC L/R No', 'gcLrNo', 'gc_lr_no', 'lrNo')),
      lr_date: parseToIsoDate(pick('LR Date', 'lrDate', 'lr_date')),
      road_permit: clean(pick('Road Permit', 'roadPermit', 'road_permit')),
      truck_no: clean(pick('Truck No', 'truckNo', 'truck_no', 'vehicleNo')),
      status: clean(pick('status', 'Status')) || 'Pending',
      note: clean(pick('note', 'Note')),
      attachments: (() => {
        if (Array.isArray(rawAttachments)) return rawAttachments;
        if (typeof rawAttachments === 'string' && rawAttachments.trim().startsWith('[')) {
          try { return JSON.parse(rawAttachments); } catch { return []; }
        }
        return [];
      })(),
      created_at: parseToIsoTimestamp(pick('createdAt', 'created_at')) || nowIso,
      updated_at: nowIso
    };
  });

  if (payload.length === 0) return 0;

  const { error } = await client.from('orders').insert(payload);
  if (error) throw new Error(error.message);
  return payload.length;
};
