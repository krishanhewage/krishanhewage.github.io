(function () {
  "use strict";

  const form = document.getElementById("amazon-search-form");
  const input = document.getElementById("amazon-search-query");
  const status = document.getElementById("amazon-search-status");
  const results = document.getElementById("amazon-search-results");
  const priceNote = document.getElementById("amazon-search-price-note");

  if (!form || !input || !status || !results || !priceNote) return;

  const endpoint = form.dataset.apiEndpoint;
  const submitButton = form.querySelector('button[type="submit"]');

  function textElement(tagName, className, value) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = value;
    return element;
  }

  function renderProduct(product) {
    const card = document.createElement("article");
    card.className = "gear-product";

    if (product.imageUrl) {
      const imageFrame = document.createElement("div");
      imageFrame.className = "gear-product-image";
      const image = document.createElement("img");
      image.src = product.imageUrl;
      image.alt = product.title;
      image.loading = "lazy";
      imageFrame.appendChild(image);
      card.appendChild(imageFrame);
    }

    const copy = document.createElement("div");
    copy.className = "gear-product-copy";
    if (product.brand) copy.appendChild(textElement("p", "gear-product-brand", product.brand));
    copy.appendChild(textElement("h3", "gear-product-title", product.title));

    if (product.features.length) {
      const featureList = document.createElement("ul");
      featureList.className = "gear-product-features";
      product.features.forEach(function (feature) {
        featureList.appendChild(textElement("li", "", feature));
      });
      copy.appendChild(featureList);
    }

    copy.appendChild(textElement("p", "gear-product-price", product.price || "See current price on Amazon"));
    const link = document.createElement("a");
    link.className = "gear-product-link";
    link.href = product.detailPageUrl;
    link.target = "_blank";
    link.rel = "sponsored nofollow noopener";
    link.append("View on Amazon ", document.createTextNode("↗"));
    copy.appendChild(link);
    card.appendChild(copy);
    return card;
  }

  async function search(query) {
    if (!endpoint) {
      status.textContent = "Live product search is not connected yet. Deploy the Creators API worker and set this form's data-api-endpoint.";
      return;
    }

    const url = new URL(endpoint, window.location.href);
    if (url.protocol !== "https:" && url.hostname !== "localhost") {
      status.textContent = "Product search is unavailable because its endpoint is not a secure HTTPS URL.";
      return;
    }
    url.searchParams.set("q", query);
    results.replaceChildren();
    status.textContent = "Searching current Amazon listings…";
    submitButton.disabled = true;

    try {
      const response = await fetch(url.toString(), { headers: { Accept: "application/json" } });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "The product search could not be completed.");
      }

      if (!Array.isArray(payload.items) || payload.items.length === 0) {
        status.textContent = "No products found for that search. Try another creator-gear term.";
        return;
      }

      const checkedAt = new Date(payload.checkedAt);
      if (Number.isNaN(checkedAt.getTime())) {
        throw new Error("The product service returned no valid price timestamp. Please try again.");
      }

      const fragment = document.createDocumentFragment();
      payload.items.forEach(function (product) {
        fragment.appendChild(renderProduct(product));
      });
      results.appendChild(fragment);
      priceNote.textContent = "Prices and availability shown were retrieved " +
        checkedAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) +
        " (your local time) and may change. Check Amazon for current details.";
      status.textContent = "Showing " + payload.items.length + " current Amazon result" + (payload.items.length === 1 ? "" : "s") + " for “" + query + "”.";
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Product search failed. Please try again.";
    } finally {
      submitButton.disabled = false;
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    const query = input.value.trim();
    if (query.length < 2) {
      status.textContent = "Enter at least two characters to search Amazon.";
      input.focus();
      return;
    }
    search(query.slice(0, 120));
  });

  document.querySelectorAll(".gear-suggestions [data-query]").forEach(function (button) {
    button.addEventListener("click", function () {
      input.value = button.dataset.query;
      form.requestSubmit();
    });
  });
})();
