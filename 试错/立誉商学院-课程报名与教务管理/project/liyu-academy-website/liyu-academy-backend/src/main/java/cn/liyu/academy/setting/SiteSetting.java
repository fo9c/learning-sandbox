package cn.liyu.academy.setting;

import cn.liyu.academy.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "site_settings")
public class SiteSetting extends BaseEntity {

    @Column(name = "setting_key", nullable = false, unique = true, length = 100)
    private String key;

    @Column(name = "setting_value", columnDefinition = "TEXT")
    private String value;

    @Column(name = "value_type", nullable = false, length = 30)
    private String valueType;

    protected SiteSetting() {
    }

    public SiteSetting(String key, String value, String valueType) {
        this.key = key;
        this.value = value;
        this.valueType = valueType;
    }

    public void update(String value, String valueType) {
        this.value = value;
        this.valueType = valueType;
    }

    public String getKey() { return key; }
    public String getValue() { return value; }
    public String getValueType() { return valueType; }
}
