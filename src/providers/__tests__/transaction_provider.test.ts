import { createAccount } from "../../models/account";
import { createTransaction } from "../../models/transaction";
import { clearAccounts } from "../../repositories/account_repository";
import {
  clearBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
import { clearTransactions } from "../../repositories/transaction_repository";
import { accountList$, accountProvider$ } from "../account_provider";
import {
  todayTransactions$,
  transactionList$,
  transactionProvider$,
  unassignedTransactions$,
} from "../transaction_provider";

const BIZ_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BIZ_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BRANCH_1 = "11111111-1111-4111-8111-111111111111";
const BRANCH_2 = "22222222-2222-4222-8222-222222222222";
const ACC_A1 = "33333333-3333-4333-8333-333333333333";

describe("transaction_provider & account_provider scoping (ADR 0007)", () => {
  beforeEach(() => {
    clearBusinessContext();
    clearAccounts();
    clearTransactions();
  });

  it("returns empty lists when activeBusinessId is null", () => {
    const nowIso = new Date().toISOString();
    accountProvider$.byId.set({
      [ACC_A1]: createAccount({
        id: ACC_A1,
        business_id: BIZ_A,
        branch_id: BRANCH_1,
        bank_id: 1,
        account_number_masked: "****1111",
        account_match_key: "1111",
        account_holder_name: "Biz A",
      }),
    });
    transactionProvider$.byId.set({
      "tx-1": createTransaction({
        id: "tx-1",
        business_id: BIZ_A,
        branch_id: BRANCH_1,
        account_id: ACC_A1,
        amount: 100,
        type: "CREDIT",
        captured_at: nowIso,
        transaction_at: nowIso,
        source_fingerprint: "fp-1",
      }),
    });

    expect(accountList$.get()).toEqual([]);
    expect(transactionList$.get()).toEqual([]);
    expect(todayTransactions$.get()).toEqual([]);
    expect(unassignedTransactions$.get()).toEqual([]);
  });

  it("filters transactionList$, todayTransactions$, and accountList$ by activeBusinessId and activeBranchId, and isolates account_id == null into unassignedTransactions$", () => {
    setActiveBusinessContext(BIZ_A, BRANCH_1);
    const nowIso = new Date().toISOString();

    const accBranch1 = createAccount({
      id: ACC_A1,
      business_id: BIZ_A,
      branch_id: BRANCH_1,
      bank_id: 1,
      account_number_masked: "****1111",
      account_match_key: "1111",
      account_holder_name: "Branch 1 Account",
    });
    const accBranchNull = createAccount({
      business_id: BIZ_A,
      branch_id: null,
      bank_id: 1,
      account_number_masked: "****0000",
      account_match_key: "0000",
      account_holder_name: "Shared Account",
    });
    const accBranch2 = createAccount({
      business_id: BIZ_A,
      branch_id: BRANCH_2,
      bank_id: 1,
      account_number_masked: "****2222",
      account_match_key: "2222",
      account_holder_name: "Branch 2 Account",
    });
    const accBizB = createAccount({
      business_id: BIZ_B,
      branch_id: BRANCH_1,
      bank_id: 1,
      account_number_masked: "****9999",
      account_match_key: "9999",
      account_holder_name: "Biz B Account",
    });
    accountProvider$.byId.set({
      [accBranch1.id]: accBranch1,
      [accBranchNull.id]: accBranchNull,
      [accBranch2.id]: accBranch2,
      [accBizB.id]: accBizB,
    });

    const txAssigned = createTransaction({
      business_id: BIZ_A,
      branch_id: BRANCH_1,
      account_id: accBranch1.id,
      amount: 500,
      type: "CREDIT",
      captured_at: nowIso,
      transaction_at: nowIso,
      source_fingerprint: "fp-assigned",
    });
    const txBranchNull = createTransaction({
      business_id: BIZ_A,
      branch_id: null,
      account_id: accBranchNull.id,
      amount: 200,
      type: "DEBIT",
      captured_at: nowIso,
      transaction_at: nowIso,
      source_fingerprint: "fp-branch-null",
    });
    const txOtherBranch = createTransaction({
      business_id: BIZ_A,
      branch_id: BRANCH_2,
      account_id: accBranch2.id,
      amount: 300,
      type: "CREDIT",
      captured_at: nowIso,
      transaction_at: nowIso,
      source_fingerprint: "fp-other-branch",
    });
    const txOtherBiz = createTransaction({
      business_id: BIZ_B,
      branch_id: BRANCH_1,
      account_id: accBizB.id,
      amount: 900,
      type: "CREDIT",
      captured_at: nowIso,
      transaction_at: nowIso,
      source_fingerprint: "fp-other-biz",
    });
    const txUnassignedA = createTransaction({
      business_id: BIZ_A,
      branch_id: BRANCH_1,
      account_id: null,
      amount: 150,
      type: "CREDIT",
      captured_at: nowIso,
      transaction_at: nowIso,
      source_fingerprint: "fp-unassigned-a",
    });
    const txUnassignedB = createTransaction({
      business_id: BIZ_B,
      branch_id: BRANCH_1,
      account_id: null,
      amount: 450,
      type: "CREDIT",
      captured_at: nowIso,
      transaction_at: nowIso,
      source_fingerprint: "fp-unassigned-b",
    });

    transactionProvider$.byId.set({
      [txAssigned.id]: txAssigned,
      [txBranchNull.id]: txBranchNull,
      [txOtherBranch.id]: txOtherBranch,
      [txOtherBiz.id]: txOtherBiz,
      [txUnassignedA.id]: txUnassignedA,
      [txUnassignedB.id]: txUnassignedB,
    });

    expect(accountList$.get().map((a) => a.id)).toEqual(
      expect.arrayContaining([accBranch1.id, accBranchNull.id]),
    );
    expect(accountList$.get()).toHaveLength(2);

    expect(transactionList$.get().map((t) => t.id)).toEqual(
      expect.arrayContaining([txAssigned.id, txBranchNull.id]),
    );
    expect(transactionList$.get()).toHaveLength(2);

    expect(todayTransactions$.get().map((t) => t.id)).toEqual(
      expect.arrayContaining([txAssigned.id, txBranchNull.id]),
    );
    expect(todayTransactions$.get()).toHaveLength(2);

    expect(unassignedTransactions$.get().map((t) => t.id)).toEqual([
      txUnassignedA.id,
    ]);
  });
});
