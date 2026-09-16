/* Return-reason intelligence: maps what the buyer clicked to the SAFE-T
   reason you should pick, and writes the statement that goes in the box. */
(function (global) {
  'use strict';

  var SAFET_REASONS = {
    BUYER_FAULTED: 'Buyer faulted return reason/ buyer used inaccurate return reason',
    LABEL_CHARGE: 'I have issue with label charge/ outbound shipping',
    DAMAGED_USED: 'I received damaged/ used item',
    DIFFERENT_EMPTY: 'I received different item/ empty box',
    MISSING_PARTS: 'I received item with missing parts/ accessories or incorrect quantity',
    NOT_RECEIVED: 'I did not receive the return',
    OUT_OF_POLICY: 'The buyer was refunded out of policy'
  };

  // fault: who Amazon's system currently blames. strength: how winnable the claim is.
  var REASONS = [
    { id: 'no_longer_needed', label: 'No longer needed', fault: 'buyer',
      argument: 'The buyer selected a discretionary return reason. Nothing about the product, the packaging, or our fulfillment is implicated. This is a change-of-mind return and under Amazon\'s return policy the cost of return shipping is the buyer\'s responsibility.' },
    { id: 'bought_by_mistake', label: 'Bought by mistake', fault: 'buyer',
      argument: 'The buyer states the order itself was placed in error. The item shipped exactly as listed and arrived in sellable condition. An ordering mistake by the buyer is not a seller-faulted return and the prepaid return label should not be billed to our account.' },
    { id: 'better_price', label: 'Better price available', fault: 'buyer',
      argument: 'The buyer returned the item because they found a lower price elsewhere. That is a pricing preference, not a defect, a description error, or a fulfillment failure on our side. This is a buyer-faulted return.' },
    { id: 'no_longer_wanted', label: 'Unwanted item / gift', fault: 'buyer',
      argument: 'The return reason is that the item was simply unwanted. The product was delivered as described and comes back in sellable condition. This is a change-of-mind return, which is buyer-faulted.' },
    { id: 'didnt_approve', label: 'Didn\'t approve purchase', fault: 'buyer',
      argument: 'The buyer states the purchase was not approved on their end. That is an account-side issue entirely outside our control. We shipped accurately and on time, so the return shipping cost should not sit with the seller.' },
    { id: 'ordered_wrong_item', label: 'Ordered wrong item by mistake', fault: 'buyer',
      argument: 'The buyer selected the wrong item, size, or color at checkout. The unit we shipped matches the ASIN, title, size, and color on the detail page exactly, as the attached photos show. A buyer selection error is a buyer-faulted return.' },
    { id: 'too_small_large', label: 'Item too small / too large', fault: 'buyer',
      argument: 'The listing states the exact finished dimensions of the towel, and the returned unit matches those dimensions. The buyer chose a size that did not suit them; the listing was not inaccurate. This is a buyer-faulted return reason.' },

    { id: 'inaccurate_description', label: 'Inaccurate website description', fault: 'seller_claimed',
      argument: 'The buyer selected "inaccurate website description," but the returned unit matches the listing in every specified attribute: size, color, material, weight, and pack quantity. Our detail page lists the exact dimensions, the cotton content, and the weight per dozen, and the attached inspection photos show the returned towel meets every one of those specifications. The return reason is inaccurate and should not be recorded as seller-faulted.' },
    { id: 'defective', label: 'Item defective or doesn\'t work', fault: 'seller_claimed',
      argument: 'The buyer selected "defective," but this product is a woven cotton towel with no mechanical or electrical function that can fail. On inspection the returned unit shows no defect: no tears, no loose hems, no unraveling, no stains, and no manufacturing flaw. The attached photos document the unit as received back. The defect claim is not supported by the physical goods, so the return reason is inaccurate.' },
    { id: 'quality_inadequate', label: 'Performance or quality not adequate', fault: 'seller_claimed',
      argument: 'The buyer selected a quality-based reason, but the returned unit is the standard production item described in the listing and matches the stated weight, GSM, and construction. A subjective preference about feel or thickness is not a product defect and not a listing error. The attached photos show the unit in the same condition in which it was shipped.' },
    { id: 'wrong_item_sent', label: 'Wrong item was sent', fault: 'seller_claimed',
      argument: 'The buyer selected "wrong item was sent." The returned unit is the exact ASIN, color, and size ordered, as shown in the attached photos of the returned goods alongside the return authorization slip. We ship from a barcode-verified pick process. The claim that a different item was sent is not supported by the returned merchandise itself.' },
    { id: 'missing_parts', label: 'Missing parts or accessories', fault: 'seller_claimed',
      argument: 'The buyer selected "missing parts or accessories." This is a towel set with a fixed pack quantity and no separate accessories, and the returned package contained the full quantity shipped. The attached photos show the complete contents as returned. The stated reason does not match the goods.' },
    { id: 'not_compatible', label: 'Not compatible / didn\'t fit', fault: 'seller_claimed',
      argument: 'A fit or compatibility reason does not apply to a stocked textile item sold to published dimensions. The returned unit matches the dimensions in the listing exactly. The buyer\'s expectation differed from the published specification, which makes this a buyer-faulted return.' },
    { id: 'different_from_ordered', label: 'Different from what was ordered', fault: 'seller_claimed',
      argument: 'The returned unit is the same ASIN, color, size, and pack count that was ordered and shipped, documented in the attached photos together with the return slip that carries the order ID. There is no discrepancy between what was ordered and what was delivered, so the return reason is inaccurate.' },

    { id: 'damaged_in_shipping', label: 'Item arrived damaged', fault: 'carrier',
      argument: 'The buyer reports shipping damage. The item left our facility new, folded, and sealed in its original packaging, and our outbound photos document that. Any damage described by the buyer would have occurred in carrier transit and is not a seller-faulted return reason. The returned unit shows no manufacturing defect on inspection.' },
    { id: 'poor_packaging', label: 'Damaged due to poor packaging', fault: 'carrier',
      argument: 'The order shipped in our standard packaging for this product, which is used across thousands of shipments of this ASIN without incident. The attached photo of the returned package documents its condition on arrival back to us. Any handling damage occurred in carrier transit and is not a seller-faulted return reason.' },
    { id: 'box_damaged_item_ok', label: 'Package damaged but item is fine', fault: 'carrier',
      argument: 'The buyer confirms the product itself was not damaged, only the outer package. Outer packaging condition after transit is a carrier handling matter, not a product or listing fault. The item is in sellable condition, as the attached photos show, so this should not be charged as a seller-faulted return.' },
    { id: 'arrived_late', label: 'Item arrived too late', fault: 'carrier',
      argument: 'The order was picked, packed, and handed to the carrier within the promised ship window, and the tracking record shows the handover on time. Any delay after the carrier scan is a transit issue outside seller control, so this return should not be charged to the seller as a fulfillment failure.' },
    { id: 'missed_delivery', label: 'Missed estimated delivery date', fault: 'carrier',
      argument: 'The shipment was tendered to the carrier within the promised ship-by window. A missed delivery estimate after carrier acceptance is a transit performance issue, not a seller fault, and the return shipping cost should not be billed to our account.' },
    { id: 'extra_item', label: 'Received extra item I didn\'t buy', fault: 'buyer',
      argument: 'The return relates to an item the buyer states they did not order. Our records and the attached return slip show the shipped quantity matching the order exactly. The return reason does not reflect what was shipped.' },
    { id: 'other', label: 'Other / no reason given', fault: 'buyer',
      argument: 'No substantive return reason was provided by the buyer. There is no defect, no listing discrepancy, and no fulfillment error on this order, and the returned unit is in the condition in which it shipped. With no seller fault identified, the return shipping cost should not be charged to our account.' }
  ];

  var INSPECTIONS = [
    { id: 'as_sold', label: 'Came back clean / sellable', safet: 'BUYER_FAULTED',
      finding: 'The returned unit arrived back at our facility in clean, unused, sellable condition with no stains, odors, tears, or laundering marks.' },
    { id: 'used_washed', label: 'Used / washed / smells', safet: 'DAMAGED_USED',
      finding: 'The returned unit has clearly been used and laundered: the pile is flattened and the fabric shows wash and wear consistent with home use. It cannot be returned to sellable inventory.' },
    { id: 'dirty_stained', label: 'Dirty / stained', safet: 'DAMAGED_USED',
      finding: 'The returned unit came back soiled and stained. The condition documented in the attached photos is not the condition in which it shipped, and the unit is not resellable.' },
    { id: 'damaged_by_buyer', label: 'Damaged / cut / torn by buyer', safet: 'DAMAGED_USED',
      finding: 'The returned unit is physically damaged in a way inconsistent with a manufacturing defect: the damage pattern shows post-delivery handling. The unit is a total loss and cannot be resold.' },
    { id: 'wrong_item_back', label: 'Wrong item sent back', safet: 'DIFFERENT_EMPTY',
      finding: 'The merchandise inside the return package is not the item that was ordered and shipped on this order. The attached photos show the returned contents next to the return authorization slip carrying this order ID.' },
    { id: 'empty_box', label: 'Empty box', safet: 'DIFFERENT_EMPTY',
      finding: 'The return package arrived empty. The attached photos document the package as received, still sealed, with no merchandise inside.' },
    { id: 'short_quantity', label: 'Short quantity / missing pieces', safet: 'MISSING_PARTS',
      finding: 'The return package was short: fewer pieces came back than were shipped on this order. The attached photos document the full contents of the package as opened.' },
    { id: 'never_arrived', label: 'Never came back at all', safet: 'NOT_RECEIVED',
      finding: 'No return package has been received at our facility for this RMA, and the buyer has already been refunded.' }
  ];

  function find(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function money(value) {
    var n = parseFloat(String(value).replace(/[^0-9.]/g, ''));
    return isFinite(n) && n > 0 ? '$' + n.toFixed(2) : null;
  }

  /* Which SAFE-T dropdown option to pick. The physical condition of the
     returned goods wins; otherwise it's a buyer-faulted return reason. */
  function suggestSafetReason(claim) {
    var inspection = find(INSPECTIONS, claim.inspection) || INSPECTIONS[0];
    if (inspection.safet !== 'BUYER_FAULTED') return SAFET_REASONS[inspection.safet];
    return SAFET_REASONS.BUYER_FAULTED;
  }

  function photoLines(claim) {
    var labels = {
      box_outside: 'Photo of the sealed return package exactly as it arrived at our facility, showing the carrier label and the package condition',
      return_slip: 'Photo of the Amazon return authorization slip found inside the package, showing the RMA ID and this order ID',
      item_in_box: 'Photo of the returned merchandise inside the opened package, documenting its condition on arrival',
      extra: 'Additional supporting photo of the return'
    };
    var seen = {};
    var lines = [];
    (claim.photos || []).forEach(function (photo) {
      if (seen[photo.kind]) return;
      seen[photo.kind] = true;
      lines.push('- ' + (labels[photo.kind] || labels.extra) + '.');
    });
    return lines;
  }

  /** Builds the statement that goes into the SAFE-T claim comment box. */
  function buildNarrative(claim) {
    var reason = find(REASONS, claim.buyerReason) || find(REASONS, 'other');
    var inspection = find(INSPECTIONS, claim.inspection) || INSPECTIONS[0];
    var label = money(claim.labelCost);
    var value = money(claim.orderValue);
    var qty = claim.quantity || 1;
    var parts = [];

    parts.push(
      'Order ID: ' + (claim.orderId || '[order id]') +
      (claim.rmaId ? ' | RMA ID: ' + claim.rmaId : '') +
      (claim.asin ? ' | ASIN: ' + claim.asin : '') +
      ' | Quantity: ' + qty + '.'
    );

    parts.push(
      'We are filing this SAFE-T claim because this return was not caused by any error, defect, or fulfillment failure on our side, and the cost of the return has been charged to our seller account.' +
      (claim.itemTitle ? ' The item is ' + claim.itemTitle + '.' : '')
    );

    parts.push(
      'Buyer\'s stated return reason: "' + reason.label + '"' +
      (claim.buyerComment ? ', with the buyer comment: "' + String(claim.buyerComment).trim() + '"' : '') + '. ' +
      reason.argument
    );

    parts.push(
      'Condition of the goods on return: ' + inspection.finding +
      (claim.inspectionNotes ? ' ' + String(claim.inspectionNotes).trim() : '')
    );

    var evidence = photoLines(claim);
    if (evidence.length) {
      parts.push(
        'Supporting evidence attached to this claim:\n' + evidence.join('\n') +
        '\nThe package was photographed sealed before opening and the contents were photographed immediately on opening, so the documented condition is the condition in which the return reached us.'
      );
    }

    var ask = 'Request: ';
    if (inspection.id === 'never_arrived') {
      ask += 'the buyer was refunded but no return was ever delivered to us. We request reimbursement of the full order value' +
        (value ? ' of ' + value : '') + ' plus the return shipping label cost' + (label ? ' of ' + label : '') + '.';
    } else if (inspection.safet === 'DAMAGED_USED' || inspection.safet === 'DIFFERENT_EMPTY' || inspection.safet === 'MISSING_PARTS') {
      ask += 'the merchandise came back in a condition we cannot resell, so the refund issued to the buyer was not supported by the returned goods. We request reimbursement of the order value' +
        (value ? ' of ' + value : '') + ' and of the prepaid return label charged to our account' + (label ? ' of ' + label : '') + '.';
    } else {
      ask += 'under Amazon\'s return policy, return shipping cost on a buyer-faulted return is the buyer\'s responsibility. We request reimbursement of the prepaid return shipping label charged to our account' +
        (label ? ' of ' + label : '') + ', and that this return not be recorded against our account as a seller-faulted return.';
    }
    parts.push(ask);

    parts.push('Thank you for reviewing the attached documentation.');

    return parts.join('\n\n');
  }

  var api = {
    SAFET_REASONS: SAFET_REASONS,
    REASONS: REASONS,
    INSPECTIONS: INSPECTIONS,
    suggestSafetReason: suggestSafetReason,
    buildNarrative: buildNarrative,
    findReason: function (id) { return find(REASONS, id); },
    findInspection: function (id) { return find(INSPECTIONS, id); }
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  global.Narrative = api;
})(typeof window !== 'undefined' ? window : globalThis);
