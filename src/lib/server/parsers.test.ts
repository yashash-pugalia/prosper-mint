import { DrizzleQueryError } from "drizzle-orm";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import {
  ALL_STATEMENTS_QUERY,
  INSTITUTIONS,
  STATEMENT_PROVIDERS,
  inferInstitution,
  senderFor,
  statementProviderQuery,
} from "#lib/institutions.ts";
import { inferTransactionMeta } from "../categories";
import { isPaid } from "../index";
import { buildMonthlyCashSeries } from "../monthlyCash";
import { verifyCronRequest } from "./cronAuth";
import { decryptSecret, encryptSecret } from "./crypto";
import { calculateNetWorthBreakdown } from "./netWorth";
import { decryptPdfBytes } from "./pdfDecrypt";
import {
  getCandidatePdfPasswords,
  getPdfPasswordHint,
  getSavedAccountPdfPasswords,
  inferAccountTypeFromHeader,
  inferStatementEmailAccountType,
} from "./pdfPasswords";
import { extractPdfText } from "./pdfText";
import {
  buildStatementStorageKey,
  createPresignedPdfUrl,
  deletePdfPrefix,
  sha256Hex,
} from "./r2";
import {
  parseAxisCreditCardStatement,
  parseIciciCreditCardStatement,
  parseIdfcCreditCardStatement,
  parseStatementPdf,
  statementEmailLabel,
} from "./statementParser";
import { syncFailures } from "./syncFailures";
import { parseTxAlertEmail, samePayee } from "./txAlertParser";

test("parses HDFC Millennia credit card statement with due dates, productName, and auto-tags", () => {
  const text = `
		HDFC BANK Millennia Credit Card Statement
		Statement Date: 12/11/2026
		Payment Due Date: 02/12/2026
		Credit Card No. 518159XXXXXX0548
		TOTAL CREDIT LIMIT (Including Cash) AVAILABLE CREDIT LIMIT AVAILABLE CASH LIMIT
		C 1,87,000 C 1,86,765 C 74,800
		TOTAL AMOUNT DUE C 235.00
		MINIMUM AMOUNT DUE C 100.00
		03/11/2026| 06:13 BPPY PYMT (Ref# 123) + C 926.00 l
		05/11/2026| 19:20 SWIGGY INSTAMART C 199.00 l
		07/11/2026| 10:05 NETFLIX.COM C 649.00 l
	`;

  const parsed = parseStatementPdf({
    text,
    from: "statements@hdfcbank.net",
    subject: "Your HDFC Bank - Millennia Credit Card Statement - November-2026",
  });

  assert.ok(parsed);
  assert.equal(parsed.institution, "HDFC BANK");
  assert.equal(parsed.accountNo, "0548");
  assert.equal(parsed.productName, "Millennia");
  assert.equal(parsed.balance, 235);
  assert.equal(parsed.minimumDue, 100);
  assert.equal(parsed.dueDate, "2026-12-02");
  assert.equal(parsed.periodEnd, "2026-11-12");
  assert.equal(parsed.creditLimit, 187000);
  assert.equal(parsed.transactions.length, 3);
  assert.equal(parsed.transactions[0].amount, 926);
  assert.equal(parsed.transactions[0].tag, "Credit Bill");
  assert.equal(parsed.transactions[0].excludeFromCashflow, true);
  assert.equal(parsed.transactions[1].amount, -199);
  assert.equal(parsed.transactions[2].tag, "Subscription");
});

test("parses ICICI credit card statement with summary block, period, and transaction rows", () => {
  const text = `
		ICICI BANK Coral Credit Card Statement
		4375XXXXXXXX9012
		Statement period : October 16, 2026 to November 15, 2026
		\` 11,500.00
		\` 575.00 SPENDS OVERVIEW
		November 15, 2026
		December 3, 2026
		Credit Limit (Including cash)   Available Credit (Including cash)
		\` 2,50,000.00   \` 2,38,500.00
		10/11/2026   14586112001   AMAZON PAY INDIA   0   1,500.00
		12/11/2026   14586112002   CASHBACK CREDIT   0   250.00 CR
	`.replace(/^\s+/gm, ""); // PDF text rows start at column 0

  const parsed = parseStatementPdf({
    text,
    from: "credit_cards@icicibank.com",
    subject: "ICICI Bank Credit Card Statement",
    filename: "6528XXXXXXXX8006_123891_Retail_Coral_NORM.pdf",
  });

  assert.ok(parsed);
  assert.equal(parsed.institution, "ICICI BANK");
  assert.equal(parsed.accountNo, "9012");
  assert.equal(parsed.productName, "Coral");
  assert.equal(parsed.balance, 11500);
  assert.equal(parsed.minimumDue, 575);
  assert.equal(parsed.dueDate, "2026-12-03");
  assert.equal(parsed.periodStart, "2026-10-16");
  assert.equal(parsed.periodEnd, "2026-11-15");
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.transactions[0].amount, -1500);
  assert.equal(parsed.transactions[0].tag, "Shopping");
  assert.equal(parsed.transactions[1].amount, 250);
  assert.equal(parsed.transactions[1].tag, "Cashback");
  assert.equal(parsed.transactions[1].excludeFromCashflow, false);

  const yesParsed = parseStatementPdf({
    text: "YES Bank Credit Card Statement\nCard No: XX1122\nTotal Amount Due: INR 500.00",
    from: "cards@yesbank.in",
    subject: "YES Bank Credit Card Statement",
  });
  assert.equal(yesParsed, null);
});

test("parses IndusInd, Axis, IDFC FIRST, and Kotak credit card statements", () => {
  const indusindText = `
INDUSIND BANK TIGER CREDIT CARD STATEMENT
04/11/2026 To 03/12/2026
03/12/2026
1,78,000.00   1,77,221.88   35,600.00   35,600.00
778.00 DR
100.00
778.12 DR
23/12/2026   100.00
4147XXXXXXXX0327 (Mention your full Credit Card No.)
15/11/2026   DISTRICT DINING GURUGRAM IN   RESTAURANTS   0   2.00 CR
15/11/2026   BIG TREE ENTERTAINMENT MUMBAI IN   CINEMA   8   778.18 DR
	`;
  const indus = parseStatementPdf({
    text: indusindText,
    from: "creditcard.estatements@indusind.com",
    subject:
      "Your IndusInd Bank Credit Card statement for period 04-Nov-26 to 03-Dec-26",
  });
  assert.ok(indus);
  assert.equal(indus.institution, "INDUSIND BANK");
  assert.equal(indus.accountNo, "0327");
  assert.equal(indus.productName, "TIGER");
  assert.equal(indus.balance, 778);
  assert.equal(indus.minimumDue, 100);
  assert.equal(indus.dueDate, "2026-12-23");
  assert.equal(indus.periodEnd, "2026-12-03");
  assert.equal(indus.periodStart, "2026-11-04");
  assert.equal(indus.creditLimit, 178000);
  assert.equal(indus.transactions.length, 2);
  assert.equal(indus.transactions[0].amount, 2);
  assert.equal(indus.transactions[1].amount, -778.18);

  const axisText = `
PAYMENT SUMMARY
Total Payment Due   Minimum Payment Due   Statement Period   Payment Due Date   Statement Generation Date
03/11/2026 - 01/12/2026   21/12/2026   01/12/2026 415.80   Dr   100.00   Dr
653047******8350   32,000.00   31,584.20   3,200.00
Account Summary
15/11/2026   DISTRICT DINING RZP   RESTAURANTS   2.00 Dr
22/11/2026   UPI/DOMINOSPIZZA   RESTAURANTS   415.80 Dr
**** End of Statement ****
Neo Rupay Credit Card Statement
	`;
  const axis = parseStatementPdf({
    text: axisText,
    from: "cc.statements@axis.bank.in",
    subject:
      "Your Axis Bank Neo Rupay Credit Card Statement ending XX50 - December 2026",
  });
  assert.ok(axis);
  assert.equal(axis.accountNo, "8350");
  assert.equal(axis.balance, 415.8);
  assert.equal(axis.dueDate, "2026-12-21");
  assert.equal(axis.periodStart, "2026-11-03");
  assert.equal(axis.periodEnd, "2026-12-01");
  assert.equal(axis.transactions.length, 2);

  const idfcText = `
Credit Card Statement
Payments & Refunds
16/Dec/2026
r 14,602.82 DR
Minimum Amount Due
r 293.00 DR
Credit Limit
r 2,30,000
(FIRST Select XX4534)
Statement Date: 01/Dec/2026
Statement Period
02/Nov/2026 - 01/Dec/2026
Card Number: XXXX 4534
30 Oct 26   AGODA.COM ABIAN HARM, Internet   Convert   3,352.46 DR
03 Nov 26   BillDesk BBPS CC
Payment/DP116307130145hUbggq   81,094.36 CR
	`;
  const idfc = parseStatementPdf({
    text: idfcText,
    from: "statement@idfcfirst.bank.in",
    subject: "Your FIRST Select Credit Card Statement",
  });
  assert.ok(idfc);
  assert.equal(idfc.accountNo, "4534");
  assert.equal(idfc.productName, "FIRST Select");
  assert.equal(idfc.balance, 14602.82);
  assert.equal(idfc.minimumDue, 293);
  assert.equal(idfc.dueDate, "2026-12-16");
  assert.equal(idfc.periodStart, "2026-11-02");
  assert.equal(idfc.transactions.length, 2);
  assert.equal(idfc.transactions[0].amount, -3352.46);
  assert.equal(idfc.transactions[1].amount, 81094.36);

  const kotakText = `
Monthly statement for your   League Credit Card   X7272
Credit limit   ₹ 1,17,000.00
Available Credit limit   ₹ 1,17,000.00
Billing Date   01-Dec-2026
Total Amount Due (TAD)   ₹ 0.00
Minimum Amount Due (MAD)   ₹ 0.00
Due Date   No Payment Due
Transactions Details from 02-Nov-2026 to 01-Dec-2026
02-Nov-2026   AS0163061123262IP2R9   720.00 Cr
15-Nov-2026   DISTRICT DINING RZP   GURUGRAM   IN   Restaurants   2.00
Total Purchases   0.00
	`;
  const kotak = parseStatementPdf({
    text: kotakText,
    from: "cardstatement@kotak.bank.in",
    subject: "Dec-2026 Statement for League Credit Card X7272",
  });
  assert.ok(kotak);
  assert.equal(kotak.accountNo, "7272");
  assert.equal(kotak.productName, "League");
  assert.equal(kotak.balance, 0);
  assert.equal(kotak.periodStart, "2026-11-02");
  assert.equal(kotak.dueDate, null);
  assert.equal(kotak.transactions.length, 2);
});

test("parses HDFC savings/credit and Amex email alerts", () => {
  const rupayCcUpiAlert = parseTxAlertEmail({
    from: "alerts@hdfcbank.bank.in",
    subject: "❗ You have done a UPI txn. Check details!",
    body: `We're sharing this alert to help you quickly check a recent UPI transaction made using your RuPay Credit Card.

Transaction Details:
Rs.3936.00 has been debited from your RuPay Credit Card (ending 5121)
Paid to ******ITCH@ybl
Date: 11-12-26
UPI Transaction Reference Number: 465310092564`,
  });
  assert.ok(rupayCcUpiAlert);
  assert.equal(rupayCcUpiAlert.accountType, "credit");
  assert.equal(rupayCcUpiAlert.institution, "HDFC BANK");
  assert.equal(rupayCcUpiAlert.last4, "5121");
  assert.equal(rupayCcUpiAlert.amount, -3936);
  assert.equal(rupayCcUpiAlert.merchant, "**ITCH@ybl");

  const upiWithHeader = parseTxAlertEmail({
    from: "alerts@hdfcbank.bank.in",
    subject: "UPI",
    dateHeader: "Fri, 4 Dec 2026 20:09:10 +0530",
    body: "Rs.50.00 has been debited from your RuPay Credit Card (ending 5121) Paid to *****3kk0@pty Date: 04-12-26",
  });
  assert.equal(upiWithHeader?.date.toISOString(), "2026-12-04T14:39:10.000Z");

  const hdfcCardSwipe = parseTxAlertEmail({
    from: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>",
    subject: "A payment was made using your Credit Card",
    body: "We would like to inform you that Rs. 599.00 has been debited from your HDFC Bank Credit Card ending 1322 towards Eas*ORACURA on 06 Dec, 2026 at 12:35:40. To check",
  });
  assert.ok(hdfcCardSwipe);
  assert.equal(hdfcCardSwipe.last4, "1322");
  assert.equal(hdfcCardSwipe.amount, -599);
  assert.equal(hdfcCardSwipe.merchant, "Eas*ORACURA");
  assert.equal(hdfcCardSwipe.date.toISOString(), "2026-12-06T07:05:40.000Z");

  const hdfcSavingsUpi = parseTxAlertEmail({
    from: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>",
    subject: "❗  You have done a UPI txn. Check details!",
    body: "Rs.89.00 is debited from your account ending 1601 towards VPA **************.brk@validicici (ZERODHA BROKING LIMITED) on 04-12-26. UPI transaction reference no.: 303036442689.",
  });
  assert.ok(hdfcSavingsUpi);
  assert.equal(hdfcSavingsUpi.accountType, "savings");
  assert.equal(hdfcSavingsUpi.last4, "1601");
  assert.equal(hdfcSavingsUpi.merchant, "**.brk@validicici");
  assert.equal(hdfcSavingsUpi.date.toISOString().slice(0, 10), "2026-12-04");

  const hdfcImps = parseTxAlertEmail({
    from: "alerts@hdfcbank.bank.in",
    subject: "View: Account update for your HDFC Bank A/c",
    body: "INR 10000.00 has been debited from your account ending xxxxxxxxxx1601 on 03-12-26 and credited to the account ending xxxxxxxxxx7860 via IMPS.",
  });
  assert.ok(hdfcImps);
  assert.equal(hdfcImps.amount, -10000);
  assert.equal(hdfcImps.merchant, "IMPS to a/c 7860");

  for (const body of [
    "588 is your verification code generated on HDFCBank.com.",
    "You have successfully reset your NetBanking password.",
  ])
    assert.equal(
      parseTxAlertEmail({
        from: "alerts@hdfcbank.bank.in",
        subject: "s",
        body,
      }),
      null,
    );
  assert.equal(
    parseTxAlertEmail({
      from: "alerts@icicibank.com",
      subject: "s",
      body: "INR 1,499.00 spent on Credit Card XX5678",
    }),
    null,
  );

  const amexAlert = parseTxAlertEmail({
    from: "American Express <donotreply@communication.americanexpress.co.in>",
    subject: "Your transaction update",
    body: "A transaction has been initiated on your Card.\nAccount ending:\n1009\nDate:\n03-12-2026\nMerchant:\nUBER\nAmount:\nINR 173.69\nIf you do not recognize this",
  });
  assert.ok(amexAlert);
  assert.equal(amexAlert.institution, "AMERICAN EXPRESS");
  assert.equal(amexAlert.accountType, "credit");
  assert.equal(amexAlert.last4, "1009");
  assert.equal(amexAlert.amount, -173.69);
  assert.equal(amexAlert.merchant, "UBER");
  assert.equal(amexAlert.date.toISOString().slice(0, 10), "2026-12-03");
});

test("parses IDFC, Yes, ICICI credit card and SBI debit card email alerts", () => {
  const idfc = parseTxAlertEmail({
    from: "<noreply@idfcfirstbank.com>",
    subject: "Debit Alert: Your IDFC FIRST Bank Credit Card",
    body: "Your transaction was successful! INR 2.00 was spent using your IDFC FIRST Bank Credit Card ending XX4534 at DISTRICT DINING on 22 DEC 2026 at 06:26 PM. Available Limit: INR 229998",
  });
  assert.ok(idfc);
  assert.equal(idfc.institution, "IDFC FIRST BANK");
  assert.equal(idfc.accountType, "credit");
  assert.equal(idfc.last4, "4534");
  assert.equal(idfc.amount, -2);
  assert.equal(idfc.merchant, "DISTRICT DINING");
  assert.equal(idfc.date.toISOString(), "2026-12-22T12:56:00.000Z");

  const idfcRefund = parseTxAlertEmail({
    from: "noreply@idfcfirstbank.com",
    subject: "Transaction reversal!",
    dateHeader: "Wed, 23 Dec 2026 13:39:56 +0530",
    body: "Dear Cardmember, Transaction of INR 2.00 made at on 22-12-2026 has been refunded to your IDFC FIRST Bank Credit Card ending XX4534. As per RBI guidelines...",
  });
  assert.ok(idfcRefund);
  assert.equal(idfcRefund.last4, "4534");
  assert.equal(idfcRefund.amount, 2);
  assert.equal(idfcRefund.date.toISOString(), "2026-12-23T08:09:56.000Z");

  const yes = parseTxAlertEmail({
    from: "YES BANK Alerts <alerts@yes.bank.in>",
    subject: "YES BANK - Transaction Alert",
    body: "INR 1,002.50 has been spent on your YES BANK Credit Card ending with 9207 at DISTRICT DINING RZP on 22-12-2026 at 06:38:24 pm. Avl Bal INR 62,998.00.",
  });
  assert.ok(yes);
  assert.equal(yes.institution, "YES BANK");
  assert.equal(yes.last4, "9207");
  assert.equal(yes.amount, -1002.5);
  assert.equal(yes.merchant, "DISTRICT DINING RZP");
  assert.equal(yes.date.toISOString(), "2026-12-22T13:08:24.000Z");

  const icici = parseTxAlertEmail({
    from: "credit_cards@icici.bank.in",
    subject: "Transaction alert for your ICICI Bank Credit Card",
    dateHeader: "Tue, 22 Dec 2026 18:40:33 +0530",
    body: "Your ICICI Bank Credit Card XX4005 has been used for a transaction of INR 2.00 on Dec 22, 2026 at 06:34:06. Info: DISTRICT DINING. The Available Credit Limit on your card is INR 1,29,998.00",
  });
  assert.ok(icici);
  assert.equal(icici.institution, "ICICI BANK");
  assert.equal(icici.last4, "4005");
  assert.equal(icici.merchant, "DISTRICT DINING");
  assert.equal(icici.date.toISOString(), "2026-12-22T13:04:06.000Z");
  assert.equal(
    parseTxAlertEmail({
      from: "credit_cards@icici.bank.in",
      subject: "Your statement",
      body: "Your ICICI Bank Credit Card statement is attached.",
    }),
    null,
  );

  const sbi = parseTxAlertEmail({
    from: "donotreply.sbionline@alerts.sbi.co.in",
    subject: "Transaction alert for your State Bank of India Debit Card",
    body: "Dear Valued SBI Debit Card Holder, Description Value Terminal Owner Name DISTRICT DINING Terminal Id 89106530 Date &amp; Time Dec 22, 2026, 18:37 Transaction Number 635613390604 Amount (INR) 2.00 Last 4 Digit of Card X7873 Transaction Type PURCHASE",
  });
  assert.ok(sbi);
  assert.equal(sbi.institution, "STATE BANK OF INDIA");
  assert.equal(sbi.accountType, "savings");
  assert.equal(sbi.last4, "7873");
  assert.equal(sbi.amount, -2);
  assert.equal(sbi.merchant, "DISTRICT DINING");
  assert.equal(sbi.date.toISOString(), "2026-12-22T13:07:00.000Z");
});

test("parses SBI savings account credit and debit email alerts", () => {
  const alert = (body: string) =>
    parseTxAlertEmail({
      from: "cbsalerts.sbi@alerts.sbi.bank.in <cbsalerts.sbi@alerts.sbi.bank.in>",
      subject: "CBSSBI ALERT",
      dateHeader: "Thu, 24 Dec 2026 19:13:00 +0530",
      body,
    });
  const credit = alert(
    "Greetings from SBI ! Your A/C XXXXX127860 has credit for VREF 41784127860 157247 22DEC2 of Rs 2.00 on 24/12/26. Avl Bal Rs 11,470.94.-SBI",
  );
  assert.ok(credit);
  assert.equal(credit.institution, "STATE BANK OF INDIA");
  assert.equal(credit.accountType, "savings");
  assert.equal(credit.last4, "7860");
  assert.equal(credit.amount, 2);
  assert.equal(credit.tag, null);
  assert.equal(credit.merchant, "VREF 41784127860 157247 22DEC2");
  assert.equal(credit.availableBalance, 11470.94);
  assert.equal(credit.date.toISOString(), "2026-12-24T13:43:00.000Z");

  const debit = alert(
    "Your A/C XXXXX127860 has a debit by NACH of Rs 1,500.00 on 23/12/26. Avl Bal Rs 9,970.94.-SBI",
  );
  assert.equal(debit?.amount, -1500);
  assert.equal(debit?.merchant, "NACH");
});

test("parses IndusInd card, DCB account and HDFC card refund email alerts", () => {
  const indus = parseTxAlertEmail({
    from: '"transactionalert@indusind.com" <transactionalert@indusind.com>',
    subject: "Transaction Alert - IndusInd Bank Credit Card",
    body: "The transaction on your IndusInd Bank Credit Card ending 0327 for INR 2.00 on 01-01-2027 01:35:50 pm at Tfs Yamuna Airport Serv is Approved. Available Limit: INR 177,997.88.",
  });
  assert.equal(indus?.accountType, "credit");
  assert.equal(indus?.last4, "0327");
  assert.equal(indus?.amount, -2);
  assert.equal(indus?.merchant, "Tfs Yamuna Airport Serv");
  assert.equal(indus?.date.toISOString(), "2027-01-01T08:05:50.000Z");

  const dcb = (verb: string) =>
    parseTxAlertEmail({
      from: "alerts@dcb.bank.in",
      subject: "DCB Bank email alert: Account credit intimation",
      body: `Your account number ***2403 is ${verb} by INR 23.00 on 01-01-2027 03:36:52 AM IST . Available Bal is INR 5023 For clarification please contact DCB`,
    });
  const credit = dcb("credited");
  assert.equal(credit?.accountType, "savings");
  assert.equal(credit?.last4, "2403");
  assert.equal(credit?.amount, 23);
  assert.equal(credit?.merchant, "");
  assert.equal(credit?.availableBalance, 5023);
  assert.equal(credit?.date.toISOString(), "2026-12-31T22:06:52.000Z");
  assert.equal(dcb("debited")?.amount, -23);

  const refund = parseTxAlertEmail({
    from: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>",
    subject: "A refund was processed to your Credit Card from the merchant",
    body: "A transaction reversal of Rs. 279.65 has been initiated to your HDFC Bank Credit Card ending 1322 From Merchant: UBER INDIA SYSTEMS Date Time: 01 Jan, 2027 at 21:18:48 Please allow up to 48 hours",
  });
  assert.equal(refund?.last4, "1322");
  assert.equal(refund?.amount, 279.65);
  assert.equal(refund?.merchant, "UBER INDIA SYSTEMS");
  assert.equal(refund?.date.toISOString(), "2027-01-01T15:48:48.000Z");
});

test("parses SBI YONO savings account statement and generates SBI mobile+DOB password", () => {
  const pwds = getCandidatePdfPasswords({
    name: "Asha Sharma",
    dob: "2004-11-15",
    phone: "9876512345",
    institution: "STATE BANK OF INDIA",
  });
  assert.ok(pwds.includes("12345151104"));

  const sbiText = `
		Account Summary
		Date of Statement   :   10-12-2026
		Uncleared Amount
		Clear Balance
		:
		:
		Account open Date   :
		12,863.69CR
		: CIF Number
		: Account Number
		: Product
		: IFSC Code
		91167988923
		41784127860
		REGULAR SB CHQ-INDIVIDUALS
		SBIN0031502
		Statement From   : 01-11-2026 to 30-11-2026
		STATEMENT OF ACCOUNT
		State Bank of India
		02/11/2026   02/11/2026   WDL TFR
		UPI/DR/630660872024/Axis
		Ban/UTIB/axisbbpsbi/UPI
		0097690162095 AT 31502 RAM
		MANDIR
		-   720.00   -   78,934.45
		02/11/2026   02/11/2026   DEP TFR
		UPI/CR/630645973475/ASHA
		/DCBL/asha151/UPI
		0097732162091 AT 31502 RAM
		MANDIR
		-   -   2,852.51   81,786.96
	`;

  const parsed = parseStatementPdf({
    text: sbiText,
    from: "cbssbi.cas@alerts.sbi.bank.in",
    subject: "Email Statement",
  });

  assert.ok(parsed);
  assert.equal(parsed.type, "savings");
  assert.equal(parsed.institution, "STATE BANK OF INDIA");
  assert.equal(parsed.accountNo, "41784127860");
  assert.equal(parsed.ifsc, "SBIN0031502");
  assert.equal(parsed.balance, 12863.69);
  assert.equal(parsed.periodStart, "2026-11-01");
  assert.equal(parsed.periodEnd, "2026-12-10");
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.transactions[0].amount, -720);
  assert.equal(parsed.transactions[0].merchant, "Axis Ban");
  assert.equal(parsed.transactions[1].amount, 2852.51);
  assert.equal(parsed.transactions[1].merchant, "ASHA");
});

test("parses SBI CBS statement with masked account number and DD-MM-YY credit/debit columns", () => {
  const parsed = parseStatementPdf({
    text: `
			PLEASE DO NOT SHARE YOUR ATM, DEBIT/CREDIT CARD NUMBER, PIN AND OTP WITH ANYONE ELSE.
			Welcome Mr. ASHA SHARMA
			As on 30-11-26
			P SINGLE XXXXXXX7860 OPEN INR 20539.31 0.00 0.00 20539.31
			SAVINGS ACCOUNTS
			Available Balance 20539.31
			Date Transaction Reference Ref.No./Chq.No. Credit Debit Balance
			02-11-26 UPI/DR/630660872024/Axis Ban/UTIB/axisbbpsbi/UPI - 0 720.00 78934.45
			02-11-26 UPI/CR/630645973475/ASHA /DCBL/asha151/UPI - 2852.51 0 81786.96
			Your Opening Balance on 01-11-26: 79654.45
			Your Closing Balance on 30-11-26: 20539.31
		`,
    from: "cbssbi.cas@alerts.sbi.bank.in",
    subject: "E-account statement for your SBI account(s).",
  });

  assert.ok(parsed);
  assert.equal(parsed.accountNo, "XXXXXXX7860");
  assert.equal(parsed.balance, 20539.31);
  assert.equal(parsed.periodStart, "2026-11-01");
  assert.equal(parsed.periodEnd, "2026-11-30");
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.transactions[0].amount, -720);
  assert.equal(parsed.transactions[1].amount, 2852.51);
  assert.equal(parsed.transactions[1].merchant, "ASHA");
});

test("generates candidate PDF passwords and infers credit card meta", () => {
  const pwds = getCandidatePdfPasswords({
    name: "Asha Sharma",
    dob: "1998-05-14",
    institution: "AXIS BANK",
  });
  assert.ok(pwds.includes("ASHA1405"));
  assert.ok(pwds.includes("14051998"));

  const sbiPwds = getCandidatePdfPasswords({
    dob: "1982-09-16",
    phone: "9876512345",
    institution: "STATE BANK OF INDIA",
  });
  assert.equal(sbiPwds[0], "12345160982");

  const prevKey = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  try {
    const hdfcSavingsPwds = getCandidatePdfPasswords({
      name: "Asha Sharma",
      dob: "1998-05-14",
      customPasswords: getSavedAccountPdfPasswords(
        [
          {
            institution: "HDFC BANK",
            type: "savings",
            pdfPassword: encryptSecret("12345678"),
          },
          {
            institution: "ICICI BANK",
            type: "savings",
            pdfPassword: encryptSecret("other"),
          },
        ],
        "HDFC BANK",
        "savings",
      ),
      institution: "HDFC BANK",
      accountType: "savings",
    });
    assert.deepEqual(hdfcSavingsPwds, ["12345678"]);
  } finally {
    if (prevKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = prevKey;
  }

  const hdfcCcPwds = getCandidatePdfPasswords({
    name: "Asha Sharma",
    dob: "1998-05-14",
    customPassword: "12345678",
    institution: "HDFC BANK",
    accountType: "credit",
  });
  assert.deepEqual(hdfcCcPwds, ["12345678", "ASHA1405", "asha1405"]);

  assert.equal(
    inferAccountTypeFromHeader(
      "statements@hdfcbank.net Your HDFC Bank - Millennia Credit Card Statement",
    ),
    "credit",
  );
  assert.equal(
    inferAccountTypeFromHeader(
      "Your HDFC Bank Savings Account Statement - Nov 2026",
    ),
    "savings",
  );
  assert.equal(inferAccountTypeFromHeader("Your HDFC Bank E-Statement"), null);

  const meta = inferTransactionMeta("CRED CLUB PAYMENT", 15000);
  assert.equal(meta.tag, "Credit Bill");
  assert.equal(meta.excludeFromCashflow, true);
});

test("selects statement password hints from email metadata", () => {
  const hintFor = (from: string, subject: string) => {
    const institution = inferInstitution(from);
    return getPdfPasswordHint(
      institution,
      inferStatementEmailAccountType(institution, { from, subject }),
    );
  };
  const subject = "Your e-statement";
  const savingsFrom = "SBI <CBSSBI.CAS@alerts.sbi.bank.in>";
  const savingsHint =
    INSTITUTIONS["STATE BANK OF INDIA"].savings?.pdfPasswordHint;
  assert.ok(savingsHint);
  assert.equal(hintFor(savingsFrom, subject), savingsHint);
  const cardFrom = "SBI Card <Statements@sbicard.com>";
  assert.equal(hintFor(cardFrom, subject), null);
  const otherSbiFrom = "SBI <statements@example.com>";
  assert.equal(hintFor(otherSbiFrom, "Your credit card statement"), null);
  const unknownFrom = "statements@example.com";
  assert.equal(hintFor(unknownFrom, "SBI Savings Account Statement"), null);
});

test("labels locked statements using email details without guessing missing identifiers", () => {
  assert.equal(
    statementEmailLabel("HDFC BANK", "credit", {
      subject: "Your HDFC Bank - Swiggy BLCK HDFC Bank Credit Card Statement",
      snippet: "Here is the statement for your credit card ending in 1322.",
    }),
    "Credit Card · Swiggy BLCK · ••1322",
  );
  assert.equal(
    statementEmailLabel("STATE BANK OF INDIA", "savings", {
      subject: "E-account statement for your SBI account(s).",
      snippet: "Account number XXXXX7860. Statement date: 30 Nov 2026.",
    }),
    "Savings · ••7860",
  );
  assert.equal(
    statementEmailLabel("DCB BANK", "savings", {
      subject: "Your Monthly Latest DCB Bank Consolidated Account Statement",
      snippet: "Account ending 1234 and account ending 8765 for Nov 2026.",
    }),
    "Savings",
  );
  assert.equal(
    statementEmailLabel(null, null, {
      subject: "Your December 2026 statement",
      snippet: "Reference: 1234",
    }),
    "Statement",
  );
});

test("parses DCB savings statement with period, closing balance, and balance-derived direction", () => {
  const parsed = parseStatementPdf({
    text: `
			IFSC   : DCBL0000452   Statement Period   : 01-11-2026 To 30-11-2026
			Account Number 45214600012403 - ASHA SHARMA
			Date*   Transaction Details   Cheque Number   Withdrawals   Deposits   Balance
			Opening Balance   7,852.51
			02-11-2026   UPI:PAY:630645973475/asha1234-7@okic/State Bank   2,852.51   5,000.00
			Closing Balance   5,000.00
		`,
    from: "DCB Bank <statements@dcbbank.com>",
    subject: "DCB Bank Statement",
  });
  assert.ok(parsed);
  assert.equal(parsed.institution, "DCB BANK");
  assert.equal(parsed.accountNo, "45214600012403");
  assert.equal(parsed.ifsc, "DCBL0000452");
  assert.equal(parsed.periodStart, "2026-11-01");
  assert.equal(parsed.periodEnd, "2026-11-30");
  assert.equal(parsed.balance, 5000);
  assert.equal(parsed.transactions.length, 1);
  assert.equal(parsed.transactions[0].amount, -2852.51);
});

test("parses HDFC netbanking savings statement with DD/MM/YY rows, wrapped narrations, and summary balance", () => {
  const hdfcSavingsText = `
Date   Narration   Chq./Ref.No.   Value Dt   Withdrawal Amt.   Deposit Amt.   Closing Balance 
02/11/26   NEFT CR-YESB0000001-ZERODHA BROKING
LTD-
YESF363066098327   02/11/26   50,813.19   208,189.47
DSCNB A/C-TEST USER-YESF3630660983
27
03/11/26   UPI-TEST USER-*********11-7@OKICI   0000132287470369   03/11/26   50,000.00   158,189.47
CI-SBIN0031502-132287470369-UPI
15/11/26   POS 406584XXXXXX2120 631907452900 15NOV2   0000631907452900   15/11/26   2.00   158,187.47
6 12:55:20 GURUGRAM DISTRICT DINING RZP
17/11/26   CRV POS 406584******2120   DISTRICT D   000000000000000   17/11/26   2.00   158,189.47 
STATEMENT SUMMARY :- 
Opening Balance   Dr Count   Cr Count   Debits   Credits   Closing Bal 
157,376.28   2   2   50,002.00   50,815.19   158,189.47 
Page No .: 1 
Statement of account From : 01/11/2026   To : 30/11/2026
Cust ID   : 12345678
Account No   : 50100192059999   Imperia
RTGS/NEFT IFSC : HDFC0001672   MICR : 110240203
Account Type   : SAVINGS A/C - RESIDENT(100) 
HDFC BANK LIMITED 
	`;

  const parsed = parseStatementPdf({
    text: hdfcSavingsText,
    subject: "Acct Statement_9999_10122026_11.09.23.pdf",
  });

  assert.ok(parsed);
  assert.equal(parsed.type, "savings");
  assert.equal(parsed.institution, "HDFC BANK");
  assert.equal(parsed.accountNo, "50100192059999");
  assert.equal(parsed.ifsc, "HDFC0001672");
  assert.equal(parsed.periodStart, "2026-11-01");
  assert.equal(parsed.periodEnd, "2026-11-30");
  assert.equal(parsed.balance, 158189.47);
  assert.equal(parsed.transactions.length, 4);
  assert.equal(parsed.transactions[0].amount, 50813.19);
  assert.equal(parsed.transactions[0].tag, "Investment");
  assert.ok(
    parsed.transactions[0].description.includes("ZERODHA BROKING LTD- DSCNB"),
  );
  assert.equal(parsed.transactions[1].amount, -50000);
  assert.ok(parsed.transactions[1].description.includes("CI-SBIN0031502"));
  assert.equal(parsed.transactions[2].amount, -2);
  assert.ok(
    parsed.transactions[2].description.includes("GURUGRAM DISTRICT DINING RZP"),
  );
  assert.equal(parsed.transactions[3].amount, 2);
});

test("builds deterministic R2 keys and SigV4 presigned URLs", () => {
  const key = buildStatementStorageKey({
    userId: 7,
    accountId: 12,
    periodEnd: "2026-11-30",
    uniquePart: "msg_abc/123",
  });
  assert.equal(key, "statements/user-7/account-12/2026-11-30_msg_abc123.pdf");
  assert.equal(
    sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );

  const url = createPresignedPdfUrl(
    key,
    'hdfc "nov".pdf',
    60,
    {
      accountId: "acc123",
      accessKeyId: "key123",
      secretAccessKey: "secret123",
      bucketName: "prosper-mint",
    },
    new Date("2026-12-01T00:00:00.000Z"),
  );
  const parsed = new URL(url);
  assert.equal(parsed.host, "acc123.r2.cloudflarestorage.com");
  assert.equal(
    parsed.pathname,
    "/prosper-mint/statements/user-7/account-12/2026-11-30_msg_abc123.pdf",
  );
  assert.equal(parsed.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
  assert.equal(
    parsed.searchParams.get("X-Amz-Credential"),
    "key123/20261201/auto/s3/aws4_request",
  );
  assert.equal(parsed.searchParams.get("X-Amz-Expires"), "60");
  assert.equal(
    parsed.searchParams.get("response-content-disposition"),
    'inline; filename="hdfc nov.pdf"',
  );
  assert.match(
    parsed.searchParams.get("X-Amz-Signature") ?? "",
    /^[a-f0-9]{64}$/,
  );
});

test("bulk deletes R2 objects under a prefix, page by page and by age", async (t) => {
  const object = (key: string, day: number) =>
    `<Contents><Key>${key}</Key><LastModified>2026-01-0${day}T00:00:00.000Z</LastModified></Contents>`;
  const pages = [
    object("tmp/old.pdf", 1) +
      object("tmp/new.pdf", 3) +
      "<NextContinuationToken>next=</NextContinuationToken>",
    object("tmp/older.pdf", 1),
  ];
  let listed = 0;
  let deleteResult = "<DeleteResult/>";
  const deleted: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      deleted.push(...String(init.body).match(/tmp\/\w+\.pdf/g)!);
      return new Response(deleteResult);
    }
    const token = new URL(url).searchParams.get("continuation-token");
    assert.equal(token, listed % 2 ? "next=" : null);
    return new Response(pages[listed++ % 2]);
  });
  const config = {
    accountId: "a",
    accessKeyId: "k",
    secretAccessKey: "s",
    bucketName: "b",
  };

  await deletePdfPrefix("tmp/", config, new Date("2026-01-02"));
  assert.deepEqual(deleted, ["tmp/old.pdf", "tmp/older.pdf"]);

  deleted.length = 0;
  await deletePdfPrefix("tmp/", config);
  assert.deepEqual(deleted, ["tmp/old.pdf", "tmp/new.pdf", "tmp/older.pdf"]);

  deleteResult = "<DeleteResult><Error></Error></DeleteResult>";
  await assert.rejects(deletePdfPrefix("tmp/", config), /bulk delete/);
});

function buildMinimalPdf(line?: string): Uint8Array {
  const stream = line ? `BT\n/F1 12 Tf\n72 720 Td\n(${line}) Tj\nET\n` : "";
  const header = "%PDF-1.4\n";
  const o1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const o2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
  const o3 = line
    ? "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
    : "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n";
  const o4 =
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";
  const o5 = `5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`;
  const objs = line ? [o1, o2, o3, o4, o5] : [o1, o2, o3];
  const offsets: number[] = [];
  let cursor = header.length;
  for (const obj of objs) {
    offsets.push(cursor);
    cursor += obj.length;
  }
  const pad = (n: number) => String(n).padStart(10, "0");
  const xref =
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map((off) => `${pad(off)} 00000 n \n`).join("");
  const trailer = `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`;
  return new TextEncoder().encode(header + objs.join("") + xref + trailer);
}

test("decryptPdfBytes and extractPdfText handle plain and AES-256 encrypted PDFs", async () => {
  const plain = buildMinimalPdf("HDFC Millennia Statement");
  const unchanged = await decryptPdfBytes(plain, ["12345160982"]);
  assert.equal(unchanged.decrypted, false);
  assert.equal(unchanged.bytes.byteLength, plain.byteLength);

  const plainExtracted = await extractPdfText(plain, []);
  assert.equal(plainExtracted.pageCount, 1);
  assert.equal(plainExtracted.matchedPassword, "");
  assert.match(plainExtracted.text, /HDFC Millennia Statement/);

  const { default: createQpdf } = await import("@neslinesli93/qpdf-wasm");
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const wasmPath = createRequire(
    import.meta.url || pathToFileURL(`${process.cwd()}/package.json`).href,
  ).resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm");
  const qpdf = (await createQpdf({
    locateFile: () => wasmPath,
  })) as unknown as {
    callMain: (args: string[]) => number;
    FS: {
      writeFile: (p: string, d: Uint8Array) => void;
      readFile: (p: string) => Uint8Array;
    };
  };
  qpdf.FS.writeFile("/test_plain.pdf", plain);
  assert.equal(
    qpdf.callMain([
      "--encrypt",
      "12345160982",
      "ownerpass",
      "256",
      "--",
      "/test_plain.pdf",
      "/test_enc.pdf",
    ]),
    0,
  );
  const encrypted = qpdf.FS.readFile("/test_enc.pdf").slice();
  assert.ok(Buffer.from(encrypted).includes("/Encrypt"));

  const extracted = await extractPdfText(encrypted, ["wrong", "12345160982"]);
  assert.equal(extracted.pageCount, 1);
  assert.equal(extracted.matchedPassword, "12345160982");
  assert.match(extracted.text, /HDFC Millennia Statement/);
  await assert.rejects(
    () => extractPdfText(encrypted, ["wrong"]),
    /PDF_PASSWORD_FAILED/,
  );

  const decrypted = await decryptPdfBytes(encrypted, ["wrong", "12345160982"]);
  assert.equal(decrypted.decrypted, true);
  assert.equal(Buffer.from(decrypted.bytes).includes("/Encrypt"), false);
  assert.ok(
    Buffer.from(decrypted.bytes).subarray(0, 5).toString("utf8") === "%PDF-",
  );
});

test("builds monthly end-of-month closing balance series from statement closing balances", () => {
  const accounts = [
    { id: 1, type: "savings", balance: 158189.47 },
    { id: 2, type: "savings", balance: 12863.69 },
    { id: 3, type: "cash", balance: 1500 },
  ];
  const cycles = [
    { accountId: 1, periodEnd: "2026-09-30", statementBalance: 120000 },
    { accountId: 1, periodEnd: "2026-11-30", statementBalance: 158189.47 },
    { accountId: 2, periodEnd: "2026-10-31", statementBalance: 10000 },
    { accountId: 2, periodEnd: "2026-12-10", statementBalance: 12863.69 },
  ];

  const series = buildMonthlyCashSeries(
    accounts,
    cycles,
    new Date("2026-12-10T12:00:00+05:30"),
  );
  assert.deepEqual(series, [
    { ym: "2026-09", label: "Sep 2026", balance: 121500 },
    { ym: "2026-10", label: "Oct 2026", balance: 131500 },
    { ym: "2026-11", label: "Nov 2026", balance: 169689.47 },
    { ym: "2026-12", label: "Dec 2026", balance: 172553.16 },
  ]);

  // Excluding account 1 updates all monthly points to only include accounts 2 + 3.
  const onlySbiAndCash = buildMonthlyCashSeries(
    accounts.filter((a) => a.id !== 1),
    cycles,
    new Date("2026-12-10T12:00:00+05:30"),
  );
  assert.deepEqual(onlySbiAndCash, [
    { ym: "2026-10", label: "Oct 2026", balance: 11500 },
    { ym: "2026-11", label: "Nov 2026", balance: 11500 },
    { ym: "2026-12", label: "Dec 2026", balance: 14363.69 },
  ]);

  // Fallback when no statements exist for selected accounts.
  const cashOnly = buildMonthlyCashSeries(
    [{ id: 3, type: "cash", balance: 1500 }],
    cycles,
    new Date("2026-12-10T12:00:00+05:30"),
  );
  assert.deepEqual(cashOnly, [
    { ym: "2026-12", label: "Dec 2026", balance: 1500 },
  ]);
});

test("verifyCronRequest enforces CRON_SECRET bearer auth", () => {
  const prev = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    const unconfigured = verifyCronRequest(
      new Request("https://example.com/api/cron/test"),
    );
    assert.equal(unconfigured?.status, 500);

    process.env.CRON_SECRET = "super-secret";
    const missing = verifyCronRequest(
      new Request("https://example.com/api/cron/test"),
    );
    assert.equal(missing?.status, 401);

    const wrong = verifyCronRequest(
      new Request("https://example.com/api/cron/test", {
        headers: { authorization: "Bearer wrong" },
      }),
    );
    assert.equal(wrong?.status, 401);

    const valid = verifyCronRequest(
      new Request("https://example.com/api/cron/test", {
        headers: { authorization: "Bearer super-secret" },
      }),
    );
    assert.equal(valid, null);
  } finally {
    if (prev === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prev;
  }
});

test("calculateNetWorthBreakdown computes liquid assets and card debt", () => {
  const breakdown = calculateNetWorthBreakdown([
    {
      type: "savings",
      balance: 50000,
      includeInNetWorth: true,
      status: "active",
    },
    {
      type: "savings",
      balance: 99999,
      includeInNetWorth: false,
      status: "active",
    },
    { type: "cash", balance: 2000, includeInNetWorth: true, status: "closed" },
    { type: "cash", balance: 1500, includeInNetWorth: true, status: "active" },
    {
      type: "credit",
      balance: 12000,
      includeInNetWorth: true,
      status: "active",
    },
    {
      type: "credit",
      balance: -500,
      includeInNetWorth: true,
      status: "active",
    },
  ]);

  assert.deepEqual(breakdown, {
    liquid: 51500,
    debt: 12000,
    totalAssets: 51500,
    netWorth: 39500,
  });
});

test("encryptSecret and decryptSecret roundtrip AES-256-GCM and reject plaintext", () => {
  const prev = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  try {
    const enc = encryptSecret("ABCDE1234F");
    assert.ok(enc.startsWith("enc:v1:"));
    assert.notEqual(enc, "ABCDE1234F");
    assert.equal(decryptSecret(enc), "ABCDE1234F");
    assert.throws(
      () => decryptSecret("legacy_plain"),
      /Invalid encrypted secret format/,
    );
    assert.deepEqual(
      getSavedAccountPdfPasswords(
        [{ institution: "DCB BANK", type: "savings", pdfPassword: enc }],
        "DCB BANK",
        "savings",
      ),
      ["ABCDE1234F"],
    );
  } finally {
    if (prev === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = prev;
  }
});

test("parses HDFC statement whose labels and values are printed apart, with comma dates", () => {
  const text = `
TOTAL AMOUNT DUE
C 1,307.00
MINIMUM DUE
C 200.00
DUE DATE
21 Dec, 2026
Credit Card No.
Statement Date
Billing Period
526873XXXXXX1322
01 Dec, 2026
02 Nov, 2026 - 01 Dec, 2026
Swiggy BLCK HDFC Bank Credit Card Statement
`;
  const parsed = parseStatementPdf({
    text,
    from: "emailstatements.cards@hdfcbank.net",
    subject: "Swiggy BLCK HDFC Bank Credit Card Statement",
  });
  assert.ok(parsed);
  assert.equal(parsed.periodStart, "2026-11-02");
  assert.equal(parsed.periodEnd, "2026-12-01");
  assert.equal(parsed.dueDate, "2026-12-21");
});

test('reads ICICI "Statement period : Month D, YYYY to Month D, YYYY"', () => {
  const text = `
ICICI Bank Coral Credit Card
4315XXXXXXXX8006
Statement period : September 2, 2026 to December 1, 2026
`;
  const parsed = parseStatementPdf({
    text,
    from: "credit_cards@icicibank.com",
    subject: "ICICI Bank Credit Card Statement",
  });
  assert.ok(parsed);
  assert.equal(parsed.periodStart, "2026-09-02");
});

test("parses SBI Card credit card statement with 2-digit card suffix", () => {
  const text = `
SBI Card PRIME
Credit Card Number XXXX XXXX XXXX XX20
Statement Date 17 Jan 26
Total Amount Due (₹) 12,345.67
Minimum Amount Due (₹) 617.00
Credit Limit (₹) (Including cash) 2,12,000.00
Available Credit Limit (₹) 1,99,654.33
Payment Due Date 04 Feb 26
for Statement Period: 18 Dec 25 to 17 Jan 26
05 Jan 26 PAYMENT RECEIVED 000DP 3,539.00 C
06 Jan 26 SWIGGY BANGALORE IN 450.50
	`;
  const parsed = parseStatementPdf({
    text,
    subject: "SBI Card monthly statement",
  });
  assert.ok(parsed);
  assert.equal(parsed.institution, "STATE BANK OF INDIA");
  assert.equal(parsed.type, "credit");
  assert.equal(parsed.accountNo, "20");
  assert.equal(parsed.productName, "SBI Card Prime");
  assert.equal(parsed.balance, 12345.67);
  assert.equal(parsed.minimumDue, 617);
  assert.equal(parsed.creditLimit, 212000);
  assert.equal(parsed.periodStart, "2025-12-18");
  assert.equal(parsed.periodEnd, "2026-01-17");
  assert.equal(parsed.dueDate, "2026-02-04");
  assert.deepEqual(
    parsed.transactions.map((t) => t.amount),
    [3539, -450.5],
  );
});

test("parses Federal Bank credit card statement", () => {
  const text = `
Celesta Federal Bank Credit Card Statement
Credit Card Number 5241XXXXXXXX4321
Statement Period: 01/11/2026 - 30/11/2026
Total Payment Due 5,000.00
Minimum Payment Due 250.00
Credit Limit 1,00,000.00 Available Credit Limit 95,000.00
Pay by 15/12/2026
05/11/2026 AMAZON PAY MUMBAI 1,200.00
10-Nov-2026 BILLPAYMENT RECEIVED 2,000.00 Cr
	`;
  const parsed = parseStatementPdf({
    text,
    from: "statements@federalbank.co.in",
    subject: "Credit Card Statement",
  });
  assert.ok(parsed);
  assert.equal(parsed.institution, "FEDERAL BANK");
  assert.equal(parsed.accountNo, "4321");
  assert.equal(parsed.productName, "Celesta");
  assert.equal(parsed.balance, 5000);
  assert.equal(parsed.minimumDue, 250);
  assert.equal(parsed.creditLimit, 100000);
  assert.equal(parsed.periodStart, "2026-11-01");
  assert.equal(parsed.periodEnd, "2026-11-30");
  assert.equal(parsed.dueDate, "2026-12-15");
  assert.deepEqual(
    parsed.transactions.map((t) => t.amount),
    [-1200, 2000],
  );
});

test("parses Yes Bank Niyo credit card statement", () => {
  // Synthetic text copying the layout of one real statement; name, card and amounts are made up.
  const text = `TEST USER
Statement for YES BANK Card Number 4780XXXXXXXX1234
Statement Summary
Previous Balance :
Rs. 506.16 Dr
Statement Period:
02/11/2026 To 01/12/2026
Statement Date :   01/12/2026
Total Amount Due:
Rs. 1,250.50
Minimum Amount Due:
Rs. 125.00
Payment Due Date:   NO PYMT REQD Registered Mobile Number
Credit Limit:
Rs. 63,000.00
Available Credit Limit:
Rs. 61,749.50
Date   Transaction Details   Merchant Category   Amount (Rs.)
02/11/2026   PAYMENT RECEIVED BBPS - Ref No: 09999999981102003761073   506.16 Cr
05/11/2026   SWIGGY BANGALORE   1,250.50 Dr
YES BANK Niyo Credit Card SMS "Help"`;
  const parsed = parseStatementPdf({ text, subject: "Statement" });
  assert.ok(parsed);
  assert.equal(parsed.institution, "YES BANK");
  assert.equal(parsed.type, "credit");
  assert.equal(parsed.accountNo, "1234");
  assert.equal(parsed.balance, 1250.5);
  assert.equal(parsed.minimumDue, 125);
  assert.equal(parsed.creditLimit, 63000);
  assert.equal(parsed.periodStart, "2026-11-02");
  assert.equal(parsed.periodEnd, "2026-12-01");
  assert.equal(parsed.dueDate, null);
  assert.equal(parsed.productName, "Yes Niyo");
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.transactions[0].amount, 506.16);
  assert.equal(parsed.transactions[1].amount, -1250.5);
});

test("institution registry: logos exist, inference, senders and Add Account providers", () => {
  for (const inst of Object.values(INSTITUTIONS)) {
    assert.ok(inst.logo && existsSync(`static${inst.logo}`), inst.name);
  }
  assert.equal(inferInstitution("Axis Amex offers"), "AMERICAN EXPRESS");
  assert.equal(
    inferInstitution("statements@federalbank.co.in"),
    "FEDERAL BANK",
  );
  assert.equal(inferInstitution("nothing here"), null);
  assert.equal(
    senderFor("ICICI BANK", "credit", "statementSender"),
    "credit_cards@icici.bank.in",
  );
  assert.equal(
    senderFor("ICICI BANK", "savings", "statementSender"),
    undefined,
  );
  assert.match(
    statementProviderQuery("STATE BANK OF INDIA"),
    /cbssbi\.cas@alerts\.sbi\.bank\.in OR Statements@sbicard\.com/,
  );
  assert.doesNotMatch(ALL_STATEMENTS_QUERY, /\(bank\.in/);
  for (const sender of [
    "Emailstatements.cards@hdfcbank.bank.in",
    "Statements@sbicard.com",
    "fedmail@federal.bank.in",
  ])
    assert.ok(ALL_STATEMENTS_QUERY.includes(sender), sender);
  const labels = STATEMENT_PROVIDERS.map((p) => p.label);
  assert.deepEqual(
    labels,
    [...labels].sort((a, b) => a.localeCompare(b)),
  );
  const sbi = STATEMENT_PROVIDERS.find((p) => p.id === "STATE BANK OF INDIA");
  assert.deepEqual(sbi?.supports, ["savings", "credit"]);
  assert.deepEqual(sbi?.beta, ["credit"]);
  assert.deepEqual(
    STATEMENT_PROVIDERS.find((p) => p.id === "HDFC BANK")?.beta,
    ["savings"],
  );
  assert.ok(!STATEMENT_PROVIDERS.some((p) => p.id === "AMERICAN EXPRESS"));
  assert.deepEqual(STATEMENT_PROVIDERS.find((p) => p.id === "YES BANK")?.beta, [
    "credit",
  ]);
  // Yes Bank credit cards unlock with the DOB as DDMMYYYY only
  assert.deepEqual(
    getCandidatePdfPasswords({
      ...{ name: "Jonathan", dob: "1990-02-03" },
      institution: "YES BANK",
      accountType: "credit",
    }),
    ["03021990"],
  );
  // No rule (SBI Card, unknown bank) means ask the user, never try other banks' formats
  const me = { name: "Jonathan", dob: "1990-02-03", phone: "9876512345" };
  assert.deepEqual(
    getCandidatePdfPasswords({ ...me, institution: "FEDERAL BANK" }),
    [],
  );
  assert.deepEqual(
    getCandidatePdfPasswords({
      ...me,
      institution: "STATE BANK OF INDIA",
      accountType: "credit",
    }),
    [],
  );
  // Unknown bank (manual upload): every rule's profile-derived candidates, including Yes Bank's DDMMYYYY
  assert.ok(
    getCandidatePdfPasswords({ ...me, institution: null }).includes("03021990"),
  );
  // HDFC savings never auto-unlocks or guesses from DOB
  assert.deepEqual(
    getCandidatePdfPasswords({
      institution: "HDFC BANK",
      accountType: "savings",
      name: "Jo",
      dob: "1990-02-03",
    }),
    [],
  );
});

test("counts a card bill as paid when less than ₹1 is short", () => {
  const bill = { statementBalance: 415.8 };
  assert.equal(isPaid({ ...bill, amountPaid: 414.81 }), true);
  assert.equal(isPaid({ ...bill, amountPaid: 414.8 }), false);
});

test("syncFailures fails a run without logging row values", () => {
  const ok = { status: "fulfilled" as const, value: { errors: [] } };
  const loaded = { status: "fulfilled" as const, value: { failedToLoad: 0 } };
  assert.deepEqual(syncFailures(ok, loaded), []);
  assert.deepEqual(
    syncFailures(ok, { status: "fulfilled", value: { failedToLoad: 2 } }),
    ["2 alert email(s) failed to load"],
  );
  const dbError = Object.assign(new Error("null value in column"), {
    code: "23502",
    detail: "Failing row contains (SECRET)",
  });
  assert.deepEqual(
    syncFailures(
      { status: "rejected", reason: new Error("Gmail down") },
      {
        status: "rejected",
        reason: new DrizzleQueryError("insert", ["SECRET"], dbError),
      },
    ),
    ["Gmail down", "null value in column (23502)"],
  );
});

test("reads a nil Axis statement, whose zero dues have no Dr/Cr", () => {
  const parsed = parseAxisCreditCardStatement(`
Total Payment Due   Minimum Payment Due   Statement Period   Payment Due Date   Statement Generation Date
03/12/2026 - 01/01/2027   21/01/2027   01/01/2027 0.00   0.00
653047******8350   32,000.00   32,000.00   3,200.00
`);
  assert.ok(parsed);
  assert.equal(parsed.periodStart, "2026-12-03");
  assert.equal(parsed.periodEnd, "2027-01-01");
  assert.equal(parsed.dueDate, "2027-01-21");
  assert.equal(parsed.balance, 0);
  assert.equal(parsed.minimumDue, 0);
});

test("reads zero dues without DR/CR on an IDFC statement", () => {
  const parsed = parseIdfcCreditCardStatement(`
(FIRST Select XX4534)
r 0.00
Minimum Amount Due
r 0.00
`);
  assert.ok(parsed);
  assert.equal(parsed.balance, 0);
  assert.equal(parsed.minimumDue, 0);
});

test("decodes lettered ICICI amounts and drops the decoy rows", () => {
  const parsed = parseIciciCreditCardStatement(`
4315XXXXXXXX4005
\`H,QQQ.QQ \` H,QQQ.QQ
\` H,IJK.LQ \`H,IJK.LQ SPENDS OVERVIEW
January 1, 2027
January 19, 2027
22/12/2026   14823294237   DISTRICT DINING GURUGRAM IN   0   1.67
22/12/2026   14823296834   DISTRICT DINING GURUGRAM IN   0   1.67 CR
22/12/2026   14823294237   DISTRICT DINING GURUGRAM IN   0   I.QQ
22/12/2026   14823296834   DISTRICT DINING GURUGRAM IN   0   I.QQ   CR
Credit Limit   (Including cash)   Available Credit   (Including cash)
\` H,JQ,QQQ.QQ   \` H,JQ,QQQ.QQ
`);
  assert.ok(parsed);
  assert.equal(parsed.balance, 1234.5);
  assert.equal(parsed.minimumDue, 1000);
  assert.equal(parsed.creditLimit, 130000);
  assert.equal(parsed.periodEnd, "2027-01-01");
  assert.equal(parsed.dueDate, "2027-01-19");
  assert.deepEqual(
    parsed.transactions.map((t) => t.amount),
    [-2, 2],
  );
});

test("matches an alert that names no payee to the statement row", () => {
  assert.ok(samePayee("**1ab2@bank", "UPI-SAMPLE PERSON"));
  assert.ok(samePayee("Refund", "SAMPLE STORE, CITY"));
  assert.ok(samePayee("SAMPLE STORE", "SAMPLE STORE, CITY"));
  assert.ok(!samePayee("OTHER SHOP", "SAMPLE STORE, CITY"));
});
