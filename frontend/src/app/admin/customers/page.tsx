"use client";

import React, { useState } from "react";
import useSWR, { mutate } from "swr";
import { fetchWithAuth } from "@/lib/api";
import { formatToColomboTime } from "@/utils/timezone";
import { ordinal } from "@/utils/format";
import { 
  Search, Loader2, ChevronRight, X, Phone, User, 
  Send, CheckSquare, Calendar, ShoppingBag, Award, Heart,
  UserPlus, Pencil
} from "lucide-react";

type Customer = {
  phone: string;
  name: string;
  address?: string | null;
  city?: string | null;
  opted_in: boolean;
  created_at: string;
};

type CustomerDetail = Customer & {
  orders: any[];
  loyalty_codes: any[];
  referrals_given: any[];
};

export default function CustomersPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [processingOptin, setProcessingOptin] = useState(false);

  // Add / edit customer form (shared). mode "add" = new customer, "edit" = change the open customer.
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formAddress, setFormAddress] = useState("");
  const [formCity, setFormCity] = useState("");
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const queryParams = new URLSearchParams({
    page: page.toString(),
    limit: "15",
    ...(searchQuery && { search: searchQuery }),
  });

  const { data, isLoading, error } = useSWR(
    `/customers?${queryParams.toString()}`,
    fetchWithAuth
  );

  const { data: details, isLoading: loadingDetails } = useSWR<CustomerDetail>(
    selectedPhone ? `/customers/${selectedPhone}` : null,
    fetchWithAuth
  );

  const handleSendOptIn = async (phone: string) => {
    setProcessingOptin(true);
    try {
      const res = await fetchWithAuth("/referrals/optin", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
      alert(res.message || "Opt-in invitation message has been queued.");
    } catch (err: any) {
      alert(err.message || "Failed to initiate opt-in process.");
    } finally {
      setProcessingOptin(false);
    }
  };

  const handleConfirmOptIn = async (phone: string) => {
    setProcessingOptin(true);
    try {
      const res = await fetchWithAuth("/referrals/confirm-optin", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
      alert(res.message || "Customer successfully opted in.");
      mutate(`/customers/${phone}`);
      mutate(`/customers?${queryParams.toString()}`);
    } catch (err: any) {
      alert(err.message || "Failed to finalize opt-in confirmation.");
    } finally {
      setProcessingOptin(false);
    }
  };

  const openAddForm = () => {
    setFormName(""); setFormPhone(""); setFormAddress(""); setFormCity("");
    setFormError(null);
    setFormMode("add");
  };

  const openEditForm = (c: CustomerDetail) => {
    setFormName(c.name || "");
    setFormPhone(c.phone);
    setFormAddress(c.address || "");
    setFormCity(c.city || "");
    setFormError(null);
    setFormMode("edit");
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim() || !formPhone.trim()) {
      setFormError("Name and phone number are required.");
      return;
    }

    setFormSaving(true);
    try {
      if (formMode === "add") {
        const created = await fetchWithAuth("/customers", {
          method: "POST",
          body: JSON.stringify({
            phone: formPhone,
            name: formName.trim(),
            address: formAddress.trim() || null,
            city: formCity.trim() || null,
          }),
        });
        setFormMode(null);
        mutate((key: unknown) => typeof key === "string" && key.startsWith("/customers"));
        setSelectedPhone(created.phone);
      } else if (formMode === "edit" && selectedPhone) {
        const updated = await fetchWithAuth(`/customers/${selectedPhone}`, {
          method: "PATCH",
          body: JSON.stringify({
            phone: formPhone,
            name: formName.trim(),
            address: formAddress.trim() || null,
            city: formCity.trim() || null,
          }),
        });
        setFormMode(null);
        // phone is the customer's key: if it changed, follow the customer to the new number
        setSelectedPhone(updated.phone);
        mutate((key: unknown) => typeof key === "string" && key.startsWith("/customers"));
      }
    } catch (err: any) {
      setFormError(
        err.message === "CUSTOMER_EXISTS" ? "A customer with this phone number already exists." : err.message || "Failed to save customer."
      );
    } finally {
      setFormSaving(false);
    }
  };

  const formFields = (
    <form onSubmit={handleSaveCustomer} className="space-y-3">
      {formError && (
        <div className="text-xs text-rose-600 font-semibold bg-rose-50 border border-rose-100 rounded-lg p-2.5">{formError}</div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase">Customer Name *</label>
          <input
            type="text"
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            maxLength={100}
            className="mt-1 w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-amber-500"
          />
        </div>
        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase">Phone Number *</label>
          <input
            type="text"
            placeholder="e.g. 0771234567"
            value={formPhone}
            onChange={(e) => setFormPhone(e.target.value)}
            className="mt-1 w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-amber-500 font-mono"
          />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase">Delivery Address</label>
          <input
            type="text"
            value={formAddress}
            onChange={(e) => setFormAddress(e.target.value)}
            className="mt-1 w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-amber-500"
          />
        </div>
        <div>
          <label className="block text-[10px] font-bold text-slate-500 uppercase">City</label>
          <input
            type="text"
            value={formCity}
            onChange={(e) => setFormCity(e.target.value)}
            className="mt-1 w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-amber-500"
          />
        </div>
      </div>
      {formMode === "edit" && details && formPhone.trim() && formPhone.trim() !== details.phone && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg p-2.5">
          Changing the phone number moves this customer&apos;s orders, loyalty codes and referrals to the new number.
          Unsent messages are updated too; already-sent messages keep the old number.
        </p>
      )}
      <div className="flex justify-end space-x-2 pt-1">
        <button
          type="button"
          onClick={() => setFormMode(null)}
          className="text-xs bg-white border border-slate-200 text-slate-600 px-3.5 py-2 rounded-lg font-semibold hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={formSaving}
          className="flex items-center space-x-1.5 text-xs bg-slate-900 text-white px-3.5 py-2 rounded-lg font-semibold hover:bg-slate-800 disabled:opacity-50"
        >
          {formSaving && <Loader2 size={12} className="animate-spin" />}
          <span>{formMode === "add" ? "Add Customer" : "Save Changes"}</span>
        </button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6 relative">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Customers</h1>
          <p className="text-sm text-slate-500">Track registration directories and control referral enrollment flows.</p>
        </div>
        <button
          onClick={openAddForm}
          className="inline-flex items-center justify-center space-x-2 bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
        >
          <UserPlus size={16} />
          <span>Add Customer</span>
        </button>
      </div>

      {/* Add Customer Modal */}
      {formMode === "add" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setFormMode(null)} />
          <div className="relative bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4 z-10">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">Add Customer</h3>
              <button onClick={() => setFormMode(null)} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
                <X size={20} />
              </button>
            </div>
            {formFields}
          </div>
        </div>
      )}

      {/* Control Strip */}
      <div className="flex bg-white p-4 rounded-xl border border-slate-200 items-center justify-between shadow-sm">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search name or phone..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            className="pl-9 pr-4 py-2 w-full text-sm border border-slate-200 rounded-lg outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
          />
        </div>
      </div>

      {/* Primary Layout Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
            <p className="text-sm text-slate-500">Locating accounts...</p>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-sm text-rose-500">
            Error loading registry. Verify DB connection.
          </div>
        ) : data?.data.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No customer profiles matched the criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                  <th className="px-6 py-4">Customer Name</th>
                  <th className="px-6 py-4">Phone Number</th>
                  <th className="px-6 py-4">Registered Date</th>
                  <th className="px-6 py-4">Referral Opt-In Status</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.data.map((customer: Customer) => (
                  <tr 
                    key={customer.phone} 
                    onClick={() => setSelectedPhone(customer.phone)}
                    className="hover:bg-slate-50/50 transition-colors cursor-pointer"
                  >
                    <td className="px-6 py-4 font-semibold text-slate-900">{customer.name}</td>
                    <td className="px-6 py-4 text-slate-700 font-mono">{customer.phone}</td>
                    <td className="px-6 py-4 text-slate-500">
                      {formatToColomboTime(customer.created_at, false)}
                    </td>
                    <td className="px-6 py-4">
                      {customer.opted_in ? (
                        <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-100">
                          Enrolled
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded bg-slate-50 text-slate-500 text-xs font-medium border border-slate-100">
                          Inactive
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <ChevronRight className="inline-block text-slate-400" size={16} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Block */}
        {data && data.meta.total > 0 && (
          <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              Page {page} of {Math.ceil(data.meta.total / 15)} (Total {data.meta.total} records)
            </span>
            <div className="flex space-x-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                Prev
              </button>
              <button
                disabled={page >= Math.ceil(data.meta.total / 15)}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Slide-over Side Drawer Container */}
      {selectedPhone && (
        <div className="fixed inset-0 overflow-hidden z-50 flex justify-end">
          <div 
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity" 
            onClick={() => { setSelectedPhone(null); setFormMode(null); }}
          />

          <div className="relative w-full max-w-xl bg-white shadow-xl flex flex-col h-full z-10 animate-slide-in">
            {/* Drawer Header */}
            <div className="p-6 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-amber-100 text-amber-700 rounded-lg">
                  <User size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-lg">
                    {loadingDetails ? "Fetching Details..." : details?.name}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">{selectedPhone}</p>
                </div>
              </div>
              <div className="flex items-center space-x-1">
                {details && formMode !== "edit" && (
                  <button
                    onClick={() => openEditForm(details)}
                    className="flex items-center space-x-1 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 bg-white px-2.5 py-1.5 rounded-lg"
                  >
                    <Pencil size={12} />
                    <span>Edit</span>
                  </button>
                )}
                <button 
                  onClick={() => { setSelectedPhone(null); setFormMode(null); }}
                  className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {loadingDetails || !details ? (
                <div className="flex flex-col items-center justify-center h-48 space-y-2">
                  <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                  <p className="text-xs text-slate-400">Loading relation structures...</p>
                </div>
              ) : (
                <>
                  {formMode === "edit" && (
                    <div className="p-4 bg-amber-50/30 rounded-xl border border-amber-200 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700">Edit Customer</h4>
                      {formFields}
                    </div>
                  )}

                  {/* Address and City Information */}
                  {formMode !== "edit" && (details.address || details.city) && (
                    <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Location Profile</h4>
                      <p className="text-sm text-slate-800 font-medium">
                        {details.address} {details.address && details.city ? "—" : ""} {details.city}
                      </p>
                    </div>
                  )}

                  {/* Option Controls Wrapper */}
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Referral Management</h4>
                    {details.opted_in ? (
                      <div className="text-sm text-emerald-700 bg-emerald-50 p-3 rounded-lg border border-emerald-100 font-medium">
                        ✓ Registered in the referral system. Ready to evaluate codes.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-xs text-slate-500 leading-relaxed">
                          Opt this customer into the referrals program to generate invitation structures and codes.
                        </p>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleSendOptIn(details.phone)}
                            disabled={processingOptin}
                            className="flex items-center justify-center space-x-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 py-2 rounded-lg transition-colors disabled:opacity-50"
                          >
                            <Send size={12} />
                            <span>Queue Invite</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmOptIn(details.phone)}
                            disabled={processingOptin}
                            className="flex items-center justify-center space-x-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white py-2 rounded-lg transition-colors disabled:opacity-50"
                          >
                            <CheckSquare size={12} />
                            <span>Opt-In Directly</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Transactions Nested Tab List */}
                  <div className="space-y-4">
                    <div className="flex items-center space-x-2 text-slate-800 border-b border-slate-100 pb-2">
                      <ShoppingBag size={16} className="text-slate-400" />
                      <h4 className="text-sm font-bold">Transaction History ({details.orders.length})</h4>
                    </div>
                    {details.orders.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">No transactions recorded.</p>
                    ) : (
                      <div className="space-y-2">
                        {details.orders.map((order: any) => (
                          <div key={order.id} className="p-3 border border-slate-100 rounded-lg text-xs flex justify-between items-center hover:bg-slate-50/50">
                            <div>
                              <div className="font-semibold text-slate-800">
                                {order.customer_order_seq ? (
                                  <span className="mr-1.5 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-100 px-1.5 py-0.5 rounded">
                                    {ordinal(order.customer_order_seq)} order
                                  </span>
                                ) : null}
                                {order.summary}
                              </div>
                              <div className="text-slate-400 mt-1">{formatToColomboTime(order.created_at, false)}</div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-slate-900">Rs {order.final_amount}</div>
                              <span className="text-[10px] uppercase font-bold text-slate-400 block mt-1">{String(order.status).replace(/_/g, " ")}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Loyalty Codes Subsection */}
                  <div className="space-y-4">
                    <div className="flex items-center space-x-2 text-slate-800 border-b border-slate-100 pb-2">
                      <Award size={16} className="text-slate-400" />
                      <h4 className="text-sm font-bold">Loyalty Codes ({details.loyalty_codes.length})</h4>
                    </div>
                    {details.loyalty_codes.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">No loyalty codes assigned.</p>
                    ) : (
                      <div className="space-y-2">
                        {details.loyalty_codes.map((code: any) => (
                          <div key={code.id} className="p-3 border border-slate-100 rounded-lg text-xs flex justify-between items-center gap-3">
                            <div>
                              <div className="font-bold text-amber-700 font-mono">{code.code}</div>
                              <div className="text-slate-400 mt-1">Expires: {formatToColomboTime(code.expires_at, false)}</div>
                              {code.tiers && code.tiers.length > 0 && (
                                <div className="text-slate-400 mt-1">
                                  Rs {code.tiers.map((t: any) => t.amount).join(" → ")}
                                </div>
                              )}
                              {code.used_at && code.used_by_phone && code.used_by_phone !== code.customer_phone && (
                                <div className="text-slate-500 mt-1">Redeemed by {code.used_by_phone} (shared)</div>
                              )}
                            </div>
                            <div className="text-right">
                              {code.used_at ? (
                                <>
                                  <div className="font-semibold text-slate-400 line-through">Rs {code.discount_amount}</div>
                                  <span className="text-[10px] text-red-500 bg-red-50 px-1 py-0.5 rounded font-medium mt-1 inline-block">Redeemed</span>
                                </>
                              ) : code.current_amount > 0 ? (
                                <>
                                  <div className="font-semibold text-slate-800">Rs {code.current_amount} now</div>
                                  <span className="text-[10px] text-emerald-600 bg-emerald-50 px-1 py-0.5 rounded font-semibold mt-1 inline-block">Active</span>
                                </>
                              ) : (
                                <>
                                  <div className="font-semibold text-slate-400">Rs {code.discount_amount}</div>
                                  <span className="text-[10px] text-slate-500 bg-slate-100 px-1 py-0.5 rounded font-medium mt-1 inline-block">Expired</span>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Referrals Render Section */}
                  <div className="space-y-4">
                    <div className="flex items-center space-x-2 text-slate-800 border-b border-slate-100 pb-2">
                      <Heart size={16} className="text-slate-400" />
                      <h4 className="text-sm font-bold">Referrals Generated ({details.referrals_given.length})</h4>
                    </div>
                    {details.referrals_given.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">No referrals associated with this profile.</p>
                    ) : (
                      <div className="space-y-2">
                        {details.referrals_given.map((ref: any) => (
                          <div key={ref.id} className="p-3 border border-slate-100 rounded-lg text-xs flex justify-between items-center">
                            <div>
                              <div className="font-semibold text-slate-800">Referee: {ref.referee_phone}</div>
                              <div className="text-slate-400 mt-1">Initiated: {formatToColomboTime(ref.created_at, false)}</div>
                            </div>
                            <div className="text-right">
                              <span className={`text-[10px] uppercase font-bold px-1.5 py-0.5 rounded ${
                                ref.status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                              }`}>
                                {ref.status}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}