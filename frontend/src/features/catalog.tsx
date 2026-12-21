import { useId, useState } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Plus, Trash2 } from "lucide-react";
import { useList, useRead, useWrite } from "../lib/api";
import { Empty, Field, Load, Panel, Save, Table } from "../components/common";
import { Button } from "../components/ui/button";
import type { Product, Sku } from "../types";

function Images({ product }: { product: Product }) {
  const w = useWrite(),
    images = [...product.images].sort((a, b) => a.position - b.position);
  const move = (i: number, n: number) => {
    const ids = images.map((img) => img.id);
    [ids[n], ids[i]] = [ids[i], ids[n]];
    w.mutate({
      method: "PATCH",
      path: "/products/" + product.id + "/images/reorder",
      body: { imageIds: ids },
    });
  };
  return (
    <section>
      <h3>Ảnh sản phẩm</h3>
      <p className="muted">Ô đầu tiên là ảnh đại diện.</p>
      <div className="slots">
        {Array.from({ length: 5 }, (_, n) => {
          const img = images.find((x) => x.position === n + 1),
            idx = images.findIndex((x) => x.position === n + 1);
          return (
            <div key={n}>
              <label className="slot">
                {img ? (
                  <img src={img.publicUrl} alt={"Ảnh " + (n + 1)} />
                ) : (
                  <ImagePlus size={20} />
                )}
                <input
                  aria-label={"Tải ảnh vào ô " + (n + 1)}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={w.isPending}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const data = new FormData();
                      data.append("position", String(n + 1));
                      data.append("file", f);
                      w.mutate({
                        path: "/products/" + product.id + "/images",
                        body: data,
                      });
                    }
                    e.target.value = "";
                  }}
                />
              </label>
              {img && (
                <div className="image-actions">
                  <button
                    disabled={w.isPending || idx === 0}
                    aria-label="Dời ảnh trước"
                    onClick={() => move(idx, idx - 1)}
                  >
                    <ArrowLeft size={13} />
                  </button>
                  <button
                    aria-label="Xóa ảnh"
                    disabled={w.isPending}
                    onClick={() =>
                      w.mutate({
                        path: "/products/" + product.id + "/images/" + img.id,
                        method: "DELETE",
                      })
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    disabled={w.isPending || idx === images.length - 1}
                    aria-label="Dời ảnh sau"
                    onClick={() => move(idx, idx + 1)}
                  >
                    <ArrowRight size={13} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Load loading={w.isPending} error={w.error} />
    </section>
  );
}
type Variant = Pick<Sku, "skuCode" | "color" | "size" | "defaultSalePrice"> & {
  id?: string;
};
const variant = (): Variant => ({
  skuCode: "",
  color: "",
  size: "",
  defaultSalePrice: 0,
});
function Form({ product, close }: { product?: Product; close: () => void }) {
  const formId = useId();
  const [name, setName] = useState(product?.name || ""),
    [code, setCode] = useState(product?.code || ""),
    [category, setCategory] = useState(product?.category || ""),
    [url, setUrl] = useState(product?.productUrl || "");
  const [variants, setVariants] = useState<Variant[]>(
    product?.skus?.length ? product.skus : [variant()],
  );
  const w = useWrite(close),
    del = useWrite(close);
  const field = (i: number, key: keyof Variant, val: string | number) =>
    setVariants(variants.map((v, n) => (i === n ? { ...v, [key]: val } : v)));
  return (
    <Panel
      title={product ? "Sửa sản phẩm" : "Thêm sản phẩm"}
      onClose={close}
      footer={<Save form={formId} busy={w.isPending} />}
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          w.mutate({
            path: product ? "/products/" + product.id : "/products",
            method: product ? "PATCH" : "POST",
            body: {
              name,
              code,
              category,
              productUrl: url || null,
              skus: variants.map(
                ({ id, skuCode, color, size, defaultSalePrice }) => ({
                  id,
                  skuCode,
                  color,
                  size,
                  defaultSalePrice,
                }),
              ),
            },
          });
        }}
      >
        <div className="fields">
          <Field label="Mã sản phẩm" required value={code} change={setCode} />
          <Field label="Tên sản phẩm" required value={name} change={setName} />
        </div>
        <Field label="Danh mục" value={category} change={setCategory} />
        <Field
          label="Liên kết sản phẩm"
          type="url"
          value={url}
          change={setUrl}
        />
        <h3>Biến thể</h3>
        {variants.map((v, i) => (
          <div className="line" key={v.id || i}>
            <Field
              label="Mã SKU"
              required
              value={v.skuCode}
              change={(val) => field(i, "skuCode", val)}
            />
            <div className="fields">
              <Field
                label="Màu"
                value={v.color || ""}
                change={(val) => field(i, "color", val)}
              />
              <Field
                label="Kích cỡ"
                value={v.size || ""}
                change={(val) => field(i, "size", val)}
              />
              <Field
                label="Giá bán (₫)"
                type="number"
                min={0}
                value={v.defaultSalePrice ?? 0}
                change={(val) => field(i, "defaultSalePrice", Number(val))}
              />
            </div>
            {!v.id && variants.length > 1 && (
              <Button
                variant="ghost"
                onClick={() => setVariants(variants.filter((_, n) => n !== i))}
              >
                Bỏ biến thể
              </Button>
            )}
          </div>
        ))}
        <Button
          variant="outline"
          onClick={() => setVariants([...variants, variant()])}
        >
          <Plus size={15} />
          Thêm biến thể
        </Button>
        <Load loading={false} error={w.error || del.error} />
      </form>
      {product && (
        <>
          <Images product={product} />
          <Button
            variant="danger"
            disabled={del.isPending}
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
        </>
      )}
    </Panel>
  );
}
function Edit({ id, close }: { id: string; close: () => void }) {
  const q = useRead<Product>("/products/" + id);
  return q.data ? (
    <Form product={q.data} close={close} />
  ) : (
    <Panel title="Sản phẩm" onClose={close}>
      <Load loading={q.isPending} error={q.error} />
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
                  {p.images?.[0] && (
                    <img className="thumb" src={p.images[0].publicUrl} alt="" />
                  )}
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
