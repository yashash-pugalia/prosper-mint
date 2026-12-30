import assert from "node:assert/strict";
import test from "node:test";
import { parseStatementPdf, statementEmailLabel } from "./statementParser";
import { parseTxAlertEmail } from "./txAlertParser";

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

test("parses SBI YONO savings account statement", () => {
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
