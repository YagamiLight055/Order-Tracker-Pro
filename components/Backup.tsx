
import React, { useState, useEffect } from 'react';
import { db, Order } from '../db';
import { exportToCSV, parseCSV } from '../services/csvService';
import { saveSyncConfig, getSyncConfig, clearSupabaseData, importCsvToSupabase, initSupabase } from '../services/syncService';
import { getOrders } from '../services/orderService';
import { StorageMode } from '../types';

const Backup: React.FC = () => {
  const [importingLocal, setImportingLocal] = useState(false);
  const [importingCloudOrders, setImportingCloudOrders] = useState(false);
  const [exportingLocal, setExportingLocal] = useState(false);
  const [exportingCloud, setExportingCloud] = useState(false);
  const [clearingCloud, setClearingCloud] = useState(false);
  const [clearingLocal, setClearingLocal] = useState(false);
  
  const [cloudConfig, setCloudConfig] = useState({
    url: '',
    publishableKey: ''
  });

  useEffect(() => {
    const config = getSyncConfig();
    if (config) setCloudConfig(config);
  }, []);

  const handleSaveConfig = () => {
    if (!cloudConfig.url || !cloudConfig.publishableKey) {
      alert("Missing Information: Both Supabase URL and Key are required.");
      return;
    }
    saveSyncConfig(cloudConfig);
    alert("Cloud Credentials Updated.");
  };

  const handleExportLocal = async () => {
    setExportingLocal(true);
    try {
      const data = await db.orders.toArray();
      if (data.length === 0) {
        alert(`Orders database is empty.`);
        return;
      }
      exportToCSV(data, `local_orders_backup_${new Date().toISOString().split('T')[0]}.csv`);
    } catch (err) {
      alert("CSV Export failed.");
    } finally {
      setExportingLocal(false);
    }
  };

  const handleExportCloud = async () => {
    const client = initSupabase();
    if (!client) {
      alert("Please configure Cloud credentials first.");
      return;
    }
    setExportingCloud(true);
    try {
      const data = await getOrders(StorageMode.ONLINE);
      if (data.length === 0) {
        alert(`No orders found in the cloud database.`);
        return;
      }
      exportToCSV(data, `cloud_orders_export_${new Date().toISOString().split('T')[0]}.csv`);
    } catch (err: any) {
      alert(`Cloud Export failed: ${err.message}`);
    } finally {
      setExportingCloud(false);
    }
  };

  // Helper to clean placeholder cell values like '.'
  const cleanCell = (val: any): string => {
    const s = val === null || val === undefined ? '' : String(val).trim();
    return s === '.' ? '' : s;
  };

  // Helper to parse dd.mm.yyyy, m/d/yyyy or standard date strings into Local Noon timestamp
  const parseDateToNoonTimestamp = (val: any): number | null => {
    if (val === null || val === undefined) return null;
    const raw = typeof val === 'string' ? val.trim() : val;
    if (raw === '' || raw === '.') return null;
    let d: Date;

    if (typeof raw === 'string') {
      if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(raw)) {
        const [day, month, year] = raw.split('.').map(Number);
        d = new Date(year, month - 1, day, 12, 0, 0);
      } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(raw)) {
        // M/D/YYYY format (e.g. 3/30/2026)
        const [month, day, year] = raw.split('/').map(Number);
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

    // Always force to Noon local time to avoid timezone shifts
    d.setHours(12, 0, 0, 0);
    return d.getTime();
  };

  const handleImportLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingLocal(true);
    try {
      const data = await parseCSV(file);
      if (!Array.isArray(data)) throw new Error("Invalid CSV format.");

      const now = Date.now();
      const ordersToAdd: Order[] = [];

      for (const rawItem of data) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Record<string, any>;

        const pick = (...keys: string[]) => {
          for (const k of keys) {
            if (item[k] !== undefined && item[k] !== null && item[k] !== '') return item[k];
          }
          return undefined;
        };

        const soDateTs = parseDateToNoonTimestamp(
          pick('SO DATE', 'soDate', 'so_date', 'orderDate', 'order_date', 'Date', 'date')
        );
        const invDateTs = parseDateToNoonTimestamp(
          pick('INV DATE', 'invDate', 'inv_date', 'invoiceDate', 'invoice_date')
        );
        const delDateTs = parseDateToNoonTimestamp(
          pick('DEL DATE', 'delDate', 'del_date')
        );
        const lrDateTs = parseDateToNoonTimestamp(
          pick('LR Date', 'lrDate', 'lr_date')
        );
        const createdAtTs = parseDateToNoonTimestamp(pick('createdAt', 'created_at'));
        const updatedAtTs = parseDateToNoonTimestamp(pick('updatedAt', 'updated_at'));

        let attachments: string[] = [];
        if (typeof item.attachments === 'string' && item.attachments.startsWith('[')) {
          try { attachments = JSON.parse(item.attachments); } catch { attachments = []; }
        } else if (Array.isArray(item.attachments)) {
          attachments = item.attachments;
        }

        const customerCode = cleanCell(pick('CUSTOMER', 'customer'));
        const shipToCode = cleanCell(pick('Ship To Party', 'shipToParty', 'ship_to_party'));
        const shipToName = cleanCell(pick('Ship to Party Name', 'shipToPartyName', 'ship_to_party_name'));
        const shipToDest = cleanCell(pick('Ship to Party Destination', 'shipToPartyDestination', 'ship_to_party_destination'));
        const customerName = shipToName || cleanCell(pick('customerName', 'Customer Name', 'customer_name')) || shipToCode || customerCode;
        const customerCity = shipToDest || cleanCell(pick('customerCity', 'Customer City', 'customer_city', 'city'));

        ordersToAdd.push({
          "Plant": cleanCell(pick('Plant', 'plant')),
          "Invoice Number": cleanCell(pick('Invoice Number', 'invoiceNumber', 'invoice_number')),
          "INV DATE": invDateTs ?? undefined,
          "SALES ORDER": cleanCell(pick('SALES ORDER', 'salesOrder', 'sales_order', 'orderNo')),
          "SO DATE": soDateTs ?? now,
          "CUSTOMER": customerCode,
          "MATERIAL": cleanCell(pick('MATERIAL', 'material')),
          "Material Description": cleanCell(pick('Material Description', 'materialDescription', 'material_description')),
          "ITEM QTY": Number(pick('ITEM QTY', 'itemQty', 'item_qty', 'qty') ?? 0) || 0,
          "DELIVERY": cleanCell(pick('DELIVERY', 'delivery')),
          "DEL DATE": delDateTs ?? undefined,
          "DEL QTY": Number(pick('DEL QTY', 'delQty', 'del_qty') ?? 0) || 0,
          "Ship To Party": shipToCode,
          "Ship to Party Name": shipToName,
          "Ship to Party Destination": shipToDest,
          "Payer": cleanCell(pick('Payer', 'payer')),
          "Value of Part ordered": Number(pick('Value of Part ordered', 'valuePartOrdered', 'value_part_ordered') ?? 0) || 0,
          "Order type": cleanCell(pick('Order type', 'orderType', 'order_type')),
          "GC L/R No": cleanCell(pick('GC L/R No', 'gcLrNo', 'gc_lr_no', 'lrNo')),
          "LR Date": lrDateTs ?? undefined,
          "Road Permit": cleanCell(pick('Road Permit', 'roadPermit', 'road_permit')),
          "Truck No": cleanCell(pick('Truck No', 'truckNo', 'truck_no', 'vehicleNo')),
          status: cleanCell(item.status) || 'Pending',
          note: item.note !== undefined && item.note !== null ? String(item.note) : '',
          attachments,
          reasonForRejection: cleanCell(pick('reasonForRejection', 'Reason for rejection', 'reason_for_rejection')),
          customerName,
          customerCity,
          createdAt: createdAtTs ?? now,
          updatedAt: updatedAtTs ?? now,
        });
      }

      if (ordersToAdd.length > 0) {
        await db.orders.bulkAdd(ordersToAdd);
      }
      alert(`Local Import Success: Added ${ordersToAdd.length} records.`);
    } catch (err: any) {
      alert(`Import Error: ${err.message}`);
    } finally {
      setImportingLocal(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleImportRawLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingLocal(true);
    try {
      const data = await parseCSV(file, false); // No headers
      if (!Array.isArray(data)) throw new Error("Invalid CSV format.");

      const now = Date.now();
      const ordersToAdd: Order[] = [];

      for (const row of data) {
        if (!Array.isArray(row) || row.length < 5) continue;
        // Skip header row if accidentally included
        if (String(row[0] || '').trim().toLowerCase() === 'plant') continue;

        const salesOrder = cleanCell(row[3]);
        const material = cleanCell(row[6]);
        if (!salesOrder && !material) continue;

        const customerCode = cleanCell(row[5]);
        const shipToCode = cleanCell(row[14]);
        const shipToName = cleanCell(row[15]);
        const shipToDest = cleanCell(row[16]);

        ordersToAdd.push({
          status: 'Pending',
          createdAt: now,
          updatedAt: now,
          "Plant": cleanCell(row[0]),
          "Invoice Number": cleanCell(row[1]),
          "INV DATE": parseDateToNoonTimestamp(row[2]) ?? undefined,
          "SALES ORDER": salesOrder,
          "SO DATE": parseDateToNoonTimestamp(row[4]) ?? now,
          "CUSTOMER": customerCode,
          "MATERIAL": material,
          "Material Description": cleanCell(row[7]),
          "ITEM QTY": Number(row[8] || 0) || 0,
          "DELIVERY": cleanCell(row[9]),
          "DEL DATE": parseDateToNoonTimestamp(row[10]) ?? undefined,
          "DEL QTY": Number(row[11] || 0) || 0,
          // row[12] (IND. SHIP. NUMBER) and row[13] (COL SHP NO) intentionally skipped to preserve raw CSV positions
          "Ship To Party": shipToCode,
          "Ship to Party Name": shipToName,
          "Ship to Party Destination": shipToDest,
          "Payer": cleanCell(row[17]),
          "Value of Part ordered": Number(row[18] || 0) || 0,
          "Order type": cleanCell(row[19]),
          "GC L/R No": cleanCell(row[20]),
          "LR Date": parseDateToNoonTimestamp(row[21]) ?? undefined,
          "Road Permit": cleanCell(row[22]),
          "Truck No": cleanCell(row[23]),
          customerName: shipToName || shipToCode || customerCode,
          customerCity: shipToDest,
          reasonForRejection: '',
          note: '',
          attachments: []
        });
      }

      if (ordersToAdd.length > 0) {
        await db.orders.bulkAdd(ordersToAdd);
      }
      alert(`Raw Import Success: Added ${ordersToAdd.length} records.`);
    } catch (err: any) {
      alert(`Import Error: ${err.message}`);
    } finally {
      setImportingLocal(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleImportToCloud = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !cloudConfig.url) {
      alert("Please configure Cloud credentials first.");
      return;
    }
    setImportingCloudOrders(true);
    try {
      const data = await parseCSV(file);
      const count = await importCsvToSupabase(data);
      alert(`Cloud Push Success: ${count} orders synchronized to Supabase.`);
    } catch (err: any) {
      console.error(err);
      alert(`Cloud Push Failed: ${err.message}`);
    } finally {
      setImportingCloudOrders(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleWipeCloud = async () => {
    if (!confirm("WARNING: This will permanently DELETE all records from Supabase. Offline data remains safe. Proceed?")) return;
    setClearingCloud(true);
    try {
      await clearSupabaseData();
      alert("Remote database successfully cleared.");
    } catch (err: any) {
      alert(`Reset Failed: ${err.message}`);
    } finally {
      setClearingCloud(false);
    }
  };

  const handleWipeLocal = async () => {
    if (!confirm("WARNING: This will permanently DELETE all local data. Proceed?")) return;
    setClearingLocal(true);
    try {
      await Promise.all([
        db.orders.clear(),
        db.customersMaster.clear(),
        db.citiesMaster.clear(),
        db.materialsMaster.clear()
      ]);
      alert("Local device storage cleared.");
    } catch (err: any) {
      alert(`Wipe Failed: ${err.message}`);
    } finally {
      setClearingLocal(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-12 animate-in fade-in duration-700 pb-24 px-4">
      <header className="text-center">
        <h2 className="text-4xl font-black text-gray-900 tracking-tighter uppercase">Cloud & Storage</h2>
        <p className="text-gray-400 font-bold uppercase text-[10px] tracking-[0.3em] mt-2">Monthly Import & Backup Hub</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
        <section className="bg-white p-8 md:p-10 rounded-[3rem] border border-gray-100 shadow-xl space-y-8 h-full">
           <div className="flex items-center gap-4">
              <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center shadow-inner">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" /></svg>
              </div>
              <div>
                <h3 className="text-2xl font-black text-gray-900 uppercase tracking-tighter">Device Storage</h3>
                <p className="text-[10px] text-emerald-600 font-black uppercase tracking-widest">Offline Workspace</p>
              </div>
           </div>
           <div className="grid grid-cols-1 gap-4">
              <div className="bg-emerald-50/60 p-4 rounded-2xl border border-emerald-100">
                 <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">
                   Monthly Import: every CSV row is added as a new record
                 </p>
              </div>
              <div className="flex gap-2">
                 <button onClick={handleExportLocal} className="flex-1 p-5 bg-emerald-50 text-emerald-700 rounded-3xl font-black uppercase tracking-widest text-[10px] hover:bg-emerald-600 hover:text-white transition-all">Export Orders</button>
              </div>
              <label className="flex items-center justify-between p-6 bg-white border-2 border-dashed border-emerald-100 text-emerald-600 rounded-3xl hover:bg-emerald-50 cursor-pointer transition-all font-black uppercase tracking-widest text-xs">
                <input type="file" accept=".csv" className="hidden" onChange={handleImportLocal} disabled={importingLocal} />
                <span>{importingLocal ? 'Importing...' : 'Import CSV to Local'}</span>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5" /></svg>
              </label>
              <label className="flex items-center justify-between p-6 bg-emerald-50 border-2 border-dashed border-emerald-200 text-emerald-800 rounded-3xl hover:bg-emerald-100 cursor-pointer transition-all font-black uppercase tracking-widest text-xs">
                <input type="file" accept=".csv" className="hidden" onChange={handleImportRawLocal} disabled={importingLocal} />
                <span>{importingLocal ? 'Processing...' : 'Import Raw Database CSV'}</span>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
              </label>
              <button onClick={handleWipeLocal} disabled={clearingLocal} className="p-6 bg-red-50 text-red-600 rounded-3xl hover:bg-red-600 hover:text-white transition-all font-black uppercase tracking-widest text-xs">Erase Device DB</button>
           </div>
        </section>

        <section className="bg-white p-8 md:p-10 rounded-[3rem] border border-gray-100 shadow-xl space-y-8">
           <div className="flex items-center gap-4">
              <div className="w-14 h-14 bg-blue-600 text-white rounded-2xl flex items-center justify-center shadow-xl shadow-blue-100">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
              </div>
              <div>
                <h3 className="text-2xl font-black text-gray-900 uppercase tracking-tighter">Cloud Engine</h3>
                <p className="text-[10px] text-blue-600 font-black uppercase tracking-widest">Monthly Sync</p>
              </div>
           </div>
           <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3">
                <input type="text" value={cloudConfig.url} onChange={e => setCloudConfig({ ...cloudConfig, url: e.target.value })} className="w-full px-5 py-3.5 bg-gray-50 border border-transparent rounded-2xl focus:bg-white focus:border-blue-100 font-bold text-xs" placeholder="Supabase Project URL" />
                <input type="password" value={cloudConfig.publishableKey} onChange={e => setCloudConfig({ ...cloudConfig, publishableKey: e.target.value })} className="w-full px-5 py-3.5 bg-gray-50 border border-transparent rounded-2xl focus:bg-white focus:border-blue-100 font-bold text-xs" placeholder="Supabase Public API Key" />
                <button onClick={handleSaveConfig} className="w-full py-3.5 bg-blue-50 text-blue-600 rounded-2xl font-black uppercase tracking-widest text-[10px] border border-blue-100 hover:bg-blue-600 hover:text-white transition-all">Apply Cloud Setup</button>
              </div>
              <div className="grid grid-cols-1 gap-4 pt-4 border-t border-gray-50">
                 <div className="bg-blue-50/50 p-4 rounded-2xl border border-blue-100 mb-2">
                    <p className="text-[9px] font-black text-blue-700 uppercase tracking-widest flex items-center gap-2">
                       <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                       Monthly Import: Inserts all rows directly
                    </p>
                 </div>
                  <div className="grid grid-cols-1 gap-3">
                    <label className="flex items-center justify-between px-5 py-6 bg-blue-600 text-white rounded-[2rem] hover:bg-blue-700 cursor-pointer shadow-xl shadow-blue-100 transition-all font-black uppercase tracking-widest text-[10px]">
                        <input type="file" accept=".csv" className="hidden" onChange={handleImportToCloud} disabled={importingCloudOrders} />
                        <span>{importingCloudOrders ? 'Syncing...' : 'Push Order CSV'}</span>
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                    </label>
                 </div>
                 <div className="flex gap-2">
                    <button onClick={handleExportCloud} disabled={!cloudConfig.url} className="flex-1 p-4 bg-gray-50 text-gray-400 rounded-2xl font-black uppercase tracking-widest text-[9px] hover:bg-blue-50 hover:text-blue-600 transition-all">Fetch Order CSV</button>
                 </div>
                 <button onClick={handleWipeCloud} disabled={clearingCloud || !cloudConfig.url} className="p-6 bg-red-50 text-red-600 rounded-3xl hover:bg-red-600 hover:text-white transition-all font-black uppercase tracking-widest text-xs mt-4">Reset Cloud DB</button>
              </div>
           </div>
        </section>
      </div>
    </div>
  );
};

export default Backup;
