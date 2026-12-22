import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { ApiError, api, useList, useRead, useWrite } from "../lib/api";
import { Empty, Field, Load, Panel, Save, Table } from "../components/common";
import { ProductThumbnail } from "../components/ProductThumbnail";
import {
  VariantGallery,
  type GalleryImage,
} from "../components/VariantGallery";
import { skuVariantLabel } from "../lib/sku-label";
import { Button } from "../components/ui/button";
import type { Product, Sku, SkuImage } from "../types";

type Variant = Pick<Sku, "color" | "size" | "defaultSalePrice"> & {
  key: string;
  id?: string;
  images: GalleryImage[];
  originalImages?: SkuImage[];
  galleryChanged?: boolean;
};
const variant = (key: string): Variant => ({
  key,
  color: "",
  size: "",
  defaultSalePrice: 0,
  images: [],
});

type StagedFiles = WeakMap<File, { token: string; expiresAt: number }>;

async function prepareVariant(variant: Variant, staged: StagedFiles) {
  const { id, color, size, defaultSalePrice, images, originalImages } = variant;
  const fields = { id, color, size, defaultSalePrice };
  if (!variant.galleryChanged) return fields;
  const gallery = [];
  for (const image of images) {
    if ("existing" in image) {
      gallery.push({ position: image.position, imageId: image.existing.id });
    } else {
      let entry = staged.get(image.file);
      if (!entry || entry.expiresAt <= Date.now()) {
        const body = new FormData();
        body.set("file", image.file);
        const { uploadToken } = await api<{ uploadToken: string }>(
          "/product-image-staging",
          "POST",
          body,
        );
        entry = { token: uploadToken, expiresAt: Date.now() + 59 * 60_000 };
        staged.set(image.file, entry);
      }
      gallery.push({ position: image.position, uploadToken: entry.token });
    }
  }
  return { ...fields, images: gallery, expectedImages: originalImages };
}

function Form({ product, close }: { product?: Product; close: () => void }) {
  const formId = useId();
  const nextKey = useRef(0);
  const staged = useRef<StagedFiles>(new WeakMap());
  const [name, setName] = useState(product?.name || ""),
    [category, setCategory] = useState(product?.category || ""),
    [url, setUrl] = useState(product?.productUrl || "");
  const [variants, setVariants] = useState<Variant[]>(() =>
    product?.skus.length
      ? product.skus.map((sku) => ({
          ...sku,
          key: sku.id,
          originalImages: sku.images ?? [],
          images: (sku.images ?? []).map((existing) => ({
            position: existing.position,
            existing,
          })),
        }))
      : [variant("new-0")],
  );
  const w = useWrite(close),
    del = useWrite(close);
  const update = (key: string, values: Partial<Variant>) =>
    setVariants((entries) =>
      entries.map((entry) =>
        entry.key === key ? { ...entry, ...values } : entry,
      ),
    );
  const busy = w.isPending || del.isPending;
  return (
    <Panel
      title={product ? "Sửa sản phẩm" : "Thêm sản phẩm"}
      preventFileDrop
      onClose={() => {
        if (!busy) close();
      }}
      footer={<Save form={formId} busy={busy} />}
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          w.mutate(
            {
              path: product ? "/products/" + product.id : "/products",
              method: product ? "PATCH" : "POST",
              prepareBody: async () => {
                const skus = [];
                for (const entry of variants)
                  skus.push(await prepareVariant(entry, staged.current));
                return { name, category, productUrl: url || null, skus };
              },
            },
            {
              onError(error) {
                if (
                  error instanceof ApiError &&
                  error.code === "IMAGE_UPLOAD_UNAVAILABLE"
                )
                  staged.current = new WeakMap();
              },
            },
          );
        }}
      >
        <fieldset className="catalog-fields" disabled={busy}>
          <Field label="Tên sản phẩm" required value={name} change={setName} />
          <Field label="Danh mục" value={category} change={setCategory} />
          <Field
            label="Liên kết sản phẩm"
            type="url"
            value={url}
            change={setUrl}
          />
          <h3>Biến thể</h3>
          <p className="muted">
            Ảnh đầu tiên của mỗi biến thể là ảnh đại diện. Ảnh được lưu cùng sản
            phẩm.
          </p>
          {variants.map((v) => (
            <div className="line variant-editor" key={v.key}>
              <div className="fields">
                <Field
                  label="Màu"
                  value={v.color || ""}
                  change={(color) => update(v.key, { color })}
                />
                <Field
                  label="Kích cỡ"
                  value={v.size || ""}
                  change={(size) => update(v.key, { size })}
                />
                <Field
                  label="Giá bán (₫)"
                  type="number"
                  min={0}
                  value={v.defaultSalePrice ?? 0}
                  change={(val) =>
                    update(v.key, { defaultSalePrice: Number(val) })
                  }
                />
              </div>
              <VariantGallery
                images={v.images}
                label={skuVariantLabel(v)}
                disabled={busy}
                onChange={(images) =>
                  update(v.key, { images, galleryChanged: true })
                }
              />
              {!v.id && variants.length > 1 && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    setVariants(variants.filter((entry) => entry.key !== v.key))
                  }
                >
                  Bỏ biến thể
                </Button>
              )}
            </div>
          ))}
          <Button
            variant="outline"
            onClick={() =>
              setVariants([...variants, variant("new-" + ++nextKey.current)])
            }
          >
            <Plus size={15} />
            Thêm biến thể
          </Button>
        </fieldset>
        <Load loading={false} error={w.error || del.error} />
      </form>
      {product && (
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Ẩn sản phẩm khỏi danh mục đang bán?"))
              del.mutate({
                path: "/products/" + product.id,
                method: "DELETE",
              });
          }}
        >
          Xóa sản phẩm
        </Button>
      )}
    </Panel>
  );
}
function Edit({ id, close }: { id: string; close: () => void }) {
  const q = useRead<Product>("/products/" + id, true);
  const [initial, setInitial] = useState<Product>();
  useEffect(() => {
    if (q.isFetchedAfterMount && q.isSuccess)
      setInitial((current) => current ?? q.data);
  }, [q.data, q.isFetchedAfterMount, q.isSuccess]);
  return initial ? (
    <Form product={initial} close={close} />
  ) : (
    <Panel title="Sản phẩm" onClose={close} preventFileDrop>
      <Load loading={!q.error} error={q.error} />
    </Panel>
  );
}
export function Catalog() {
  const [search, setSearch] = useState(""),
    [edit, setEdit] = useState("");
  const q = useList<Product>("/products", true);
  const list = q.data?.filter((p) =>
    (p.name + " " + p.code)
      .toLocaleLowerCase("vi")
      .includes(search.toLocaleLowerCase("vi")),
  );
  return (
    <>
      <div className="toolbar">
        <input
          aria-label="Tìm sản phẩm"
          placeholder="Tìm tên hoặc mã sản phẩm…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button onClick={() => setEdit("new")}>
          <Plus size={16} />
          Thêm sản phẩm
        </Button>
      </div>
      <Load loading={q.isPending} error={q.error} />
      {list && (
        <Table heads={["Sản phẩm", "Mã sản phẩm", "Danh mục", "SKU", ""]}>
          {list.map((p) => (
            <tr key={p.id}>
              <td>
                <div className="flex gap-3 items-center">
                  <ProductThumbnail
                    src={p.skus[0]?.images?.[0]?.publicUrl}
                    label={p.name}
                  />
                  <b>{p.name}</b>
                </div>
              </td>
              <td>{p.code}</td>
              <td>{p.category || "—"}</td>
              <td>{p.skus?.length}</td>
              <td>
                <Button variant="outline" onClick={() => setEdit(p.id)}>
                  Chỉnh sửa
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {list?.length === 0 && <Empty>Chưa có sản phẩm</Empty>}
      {edit === "new" ? (
        <Form close={() => setEdit("")} />
      ) : (
        edit && <Edit id={edit} close={() => setEdit("")} />
      )}
    </>
  );
}
